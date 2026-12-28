#!/usr/bin/env node
// Creates a local .env from .env.example with fresh secrets:
// RS256 key pair, database passwords, per-service internal tokens and a demo password.
// Refuses to overwrite an existing .env (delete it yourself if you really want a new one).
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, '.env');
if (existsSync(target)) {
  console.error('.env already exists; not overwriting it.');
  process.exit(1);
}

const secret = (bytes = 24) => randomBytes(bytes).toString('base64url');
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const oneLine = (pem) => pem.trim().replace(/\r?\n/g, '\\n');
const callers = ['crop-reporting', 'ai-assessment', 'expert-review', 'notifications', 'report-management'];

const values = {
  POSTGRES_PASSWORD: secret(),
  AUTH_DB_PASSWORD: secret(),
  CROP_DB_PASSWORD: secret(),
  AI_DB_PASSWORD: secret(),
  REVIEW_DB_PASSWORD: secret(),
  NOTIFICATION_DB_PASSWORD: secret(),
  JWT_PRIVATE_KEY: oneLine(privateKey),
  JWT_PUBLIC_KEY: oneLine(publicKey),
  INTERNAL_SERVICE_CREDENTIALS: callers.map((c) => `${c}:${secret()}`).join(','),
  DEMO_PASSWORD: `Demo-${secret(9)}`,
};

const out = readFileSync(join(root, '.env.example'), 'utf8')
  .split(/\r?\n/)
  .map((line) => {
    const m = line.match(/^([A-Z0-9_]+)=$/);
    return m && values[m[1]] !== undefined ? `${m[1]}=${values[m[1]]}` : line;
  })
  .join('\n');

writeFileSync(target, out, { mode: 0o600 });
console.log('Created .env with fresh secrets.');
console.log('Demo accounts (after `npm run db:seed`): phones 0900000001-0900000004, password = DEMO_PASSWORD in .env');
