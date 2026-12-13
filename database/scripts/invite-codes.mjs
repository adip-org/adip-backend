#!/usr/bin/env node
// Invite codes for extension workers. Each code is unique and single-use: one code
// per staff member. The office creates a code, gives it to that person privately,
// and the person enters it on the sign-up screen (A03-worker).
//
//   npm run auth:invite -- --for "Kebede Alemu" --woreda ETH.004.007.006
//       one code for Kebede, only valid for that woreda (P-code or woreda UUID)
//   npm run auth:invite -- --for "Office pool" --count 5
//       five codes valid for any woreda
//   npm run auth:invites
//       list codes: who they were issued to, woreda, used or not
//
// Uses MIGRATION_DATABASE_URL from .env (owner role).
import { randomInt } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const envFile = join(root, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || process.env[m[1]] !== undefined) continue;
    process.env[m[1]] = m[2].replace(/\$\{([A-Z0-9_]+)\}/g, (_, n) => process.env[n] ?? '');
  }
}

// No 0/O, 1/I/L: easy to read aloud and type on a phone.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const part = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
const newCode = () => `${part()}-${part()}`;

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const client = new pg.Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
await client.connect();
try {
  if (process.argv.includes('--list')) {
    const { rows } = await client.query(
      `SELECT c.code, c.issued_to, w.name AS woreda, to_char(c.created_at, 'YYYY-MM-DD') AS created,
              CASE WHEN c.used_by IS NULL THEN 'unused' ELSE 'used ' || to_char(c.used_at, 'YYYY-MM-DD') END AS status
         FROM auth.invite_codes c LEFT JOIN auth.admin_areas w ON w.id = c.woreda_id
        ORDER BY c.created_at DESC`,
    );
    if (!rows.length) console.log('No invite codes yet.');
    else console.table(rows);
  } else {
    const issuedTo = arg('for');
    if (!issuedTo) throw new Error('Say who the code is for: --for "Full Name"');
    const count = Number(arg('count') ?? 1);
    if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error('--count must be 1–100');

    let woredaId = null;
    let woredaName = 'any woreda';
    const w = arg('woreda');
    if (w) {
      const { rows } = await client.query(
        `SELECT id, name FROM auth.admin_areas
          WHERE level = 'woreda' AND (pcode = $1 OR id::text = $1)`,
        [w],
      );
      if (!rows.length) throw new Error(`No woreda with P-code or ID "${w}"`);
      woredaId = rows[0].id;
      woredaName = rows[0].name;
    }

    const codes = [];
    while (codes.length < count) {
      const code = newCode();
      // The primary key guarantees uniqueness; on the rare clash, draw again.
      const res = await client.query(
        `INSERT INTO auth.invite_codes (code, woreda_id, issued_to) VALUES ($1, $2, $3)
         ON CONFLICT (code) DO NOTHING`,
        [code, woredaId, issuedTo],
      );
      if (res.rowCount) codes.push(code);
    }
    console.log(`Invite code(s) for ${issuedTo} (${woredaName}). Each works once:`);
    for (const c of codes) console.log(`  ${c}`);
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
