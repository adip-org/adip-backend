import { generateKeyPairSync } from 'node:crypto';

export const testJwtKeys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

// Must run before ReportManagementModule is imported so ConfigModule validation sees JWT_PUBLIC_KEY.
process.env.JWT_PUBLIC_KEY = testJwtKeys.publicKey;
process.env.JWT_ISSUER = 'adip-auth';
process.env.JWT_AUDIENCE = 'adip-api';
process.env.INTERNAL_SERVICE_CREDENTIALS ??=
  'report-management:test-report-secret-123456';
