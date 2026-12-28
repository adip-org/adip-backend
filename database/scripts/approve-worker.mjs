#!/usr/bin/env node
// Approve extension workers who registered themselves (A05 "Waiting for approval").
// There is no admin screen in the course scope, so the office (or a team member)
// runs this after checking the invite code they used.
//
//   npm run auth:pending                     list workers waiting for approval
//   npm run auth:approve -- 0922334455       approve one: active + assigned to the woreda they asked for
//   npm run auth:approve -- 0922334455 EW-0042   same, and record the office staff ID (shown on E05)
//
// Uses MIGRATION_DATABASE_URL from .env (owner role).
import { readFileSync, existsSync } from 'node:fs';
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

/** Same rules as apps/auth/src/users/domain/phone.ts. */
function normalizePhone(input) {
  const digits = input.replace(/[\s()+-]/g, '');
  let national = null;
  if (/^251\d{9}$/.test(digits)) national = digits.slice(3);
  else if (/^0\d{9}$/.test(digits)) national = digits.slice(1);
  else if (/^\d{9}$/.test(digits)) national = digits;
  return national && /^[79]\d{8}$/.test(national) ? `+251${national}` : null;
}

const client = new pg.Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
await client.connect();
try {
  const arg = process.argv[2];
  if (!arg || arg === '--list') {
    const { rows } = await client.query(
      `SELECT u.full_name, u.phone_normalized, a.name AS woreda, c.code AS invite_code, u.created_at
         FROM auth.users u JOIN auth.admin_areas a ON a.id = u.requested_woreda_id
         LEFT JOIN auth.invite_codes c ON c.used_by = u.id
        WHERE u.status = 'pending_approval' ORDER BY u.created_at`,
    );
    if (!rows.length) console.log('No workers are waiting for approval.');
    else console.table(rows);
  } else {
    const phone = normalizePhone(arg);
    if (!phone) throw new Error('Give the worker phone number, e.g. 0922334455');
    const staffId = process.argv[3]?.trim() || null;
    if (staffId && staffId.length > 64) throw new Error('Staff ID is at most 64 characters');
    await client.query('BEGIN');
    const { rows } = await client.query(
      `UPDATE auth.users SET status = 'active', staff_id = COALESCE($2, staff_id)
        WHERE phone_normalized = $1 AND role = 'extension_worker' AND status = 'pending_approval'
        RETURNING id, requested_woreda_id, full_name`,
      [phone, staffId],
    );
    if (!rows.length) throw new Error(`No pending extension worker with phone ${phone}`);
    await client.query(
      `INSERT INTO auth.worker_assignments (worker_id, area_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [rows[0].id, rows[0].requested_woreda_id],
    );
    await client.query('COMMIT');
    console.log(`Approved ${rows[0].full_name} (${phone}). They can sign in now.`);
  }
} catch (err) {
  await client.query('ROLLBACK').catch(() => {});
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
