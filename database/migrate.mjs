#!/usr/bin/env node
// FarmWise migration runner (plain SQL, ordered by file name, checksum ledger).
//
//   node database/migrate.mjs          apply pending migrations
//   node database/migrate.mjs --seed   ...then run database/seeds/*.mjs (idempotent)
//
// Env: MIGRATION_DATABASE_URL (owner/migrator connection).
// Optional runtime passwords: AUTH_DB_PASSWORD, CROP_DB_PASSWORD, AI_DB_PASSWORD,
// REVIEW_DB_PASSWORD, NOTIFICATION_DB_PASSWORD → enable LOGIN on adip_<service> roles.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');

function loadDotEnv() {
  const file = join(root, '.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || process.env[m[1]] !== undefined) continue;
    // Expand ${VAR} the same way Nest's ConfigModule and Docker Compose do.
    process.env[m[1]] = m[2]
      .replace(/^"(.*)"$/, '$1')
      .replace(/\$\{([A-Z0-9_]+)\}/g, (_, name) => process.env[name] ?? '');
  }
}

const RUNTIME_ROLES = {
  adip_auth: 'AUTH_DB_PASSWORD',
  adip_crop_reporting: 'CROP_DB_PASSWORD',
  adip_ai_assessment: 'AI_DB_PASSWORD',
  adip_expert_review: 'REVIEW_DB_PASSWORD',
  adip_notifications: 'NOTIFICATION_DB_PASSWORD',
};

async function migrate(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS public.schema_migrations (
      version    TEXT PRIMARY KEY,
      checksum   TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
  const applied = new Map(
    (await client.query('SELECT version, checksum FROM public.schema_migrations')).rows.map(
      (r) => [r.version, r.checksum],
    ),
  );
  const dir = join(here, 'migrations');
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  let count = 0;
  for (const file of files) {
    const sql = readFileSync(join(dir, file), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    if (applied.has(file)) {
      if (applied.get(file) !== checksum) {
        throw new Error(`${file} changed after it was applied. Add a new migration instead.`);
      }
      continue;
    }
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query(
        'INSERT INTO public.schema_migrations (version, checksum) VALUES ($1, $2)',
        [file, checksum],
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw new Error(`${file} failed: ${err.message}`);
    }
    console.log(`applied ${file}`);
    count++;
  }
  console.log(count ? `${count} migration(s) applied` : 'database is up to date');
}

async function enableRuntimeRoles(client) {
  for (const [role, envName] of Object.entries(RUNTIME_ROLES)) {
    const password = process.env[envName];
    if (!password) continue;
    const exists = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
    if (!exists.rowCount) continue;
    const { rows } = await client.query(
      `SELECT format('ALTER ROLE %I LOGIN PASSWORD %L', $1::text, $2::text) AS sql`,
      [role, password],
    );
    await client.query(rows[0].sql);
    console.log(`enabled login for ${role}`);
  }
}

async function seed(client) {
  const dir = join(here, 'seeds');
  const files = readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort();
  for (const file of files) {
    const mod = await import(pathToFileURL(join(dir, file)).href);
    await client.query('BEGIN');
    try {
      await mod.default(client);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw new Error(`seed ${file} failed: ${err.message}`);
    }
    console.log(`seeded ${file}`);
  }
}

loadDotEnv();
const url = process.env.MIGRATION_DATABASE_URL;
if (!url) {
  console.error('MIGRATION_DATABASE_URL is not set (see .env.example)');
  process.exit(1);
}
const client = new pg.Client({ connectionString: url });
try {
  await client.connect();
  await migrate(client);
  await enableRuntimeRoles(client);
  if (process.argv.includes('--seed')) await seed(client);
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
