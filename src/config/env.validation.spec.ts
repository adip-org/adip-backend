import { validateEnv } from './env.validation';

describe('validateEnv', () => {
  it('defaults PORT to 3000 and allows missing provider credentials', () => {
    expect(validateEnv({}).PORT).toBe(3000);
  });

  it('rejects an invalid PORT', () => {
    expect(() => validateEnv({ PORT: 'not-a-port' })).toThrow(/PORT/);
  });

  it('rejects partially configured Cloudinary', () => {
    expect(() => validateEnv({ CLOUDINARY_CLOUD_NAME: 'demo' })).toThrow(
      /CLOUDINARY_API_KEY/,
    );
  });

  it('accepts fully configured Cloudinary', () => {
    expect(() =>
      validateEnv({
        CLOUDINARY_CLOUD_NAME: 'demo',
        CLOUDINARY_API_KEY: 'key',
        CLOUDINARY_API_SECRET: 'secret',
      }),
    ).not.toThrow();
  });

  it('requires RESEND_API_KEY and MAIL_FROM together', () => {
    expect(() => validateEnv({ RESEND_API_KEY: 're_test' })).toThrow(
      /MAIL_FROM/,
    );
    expect(() =>
      validateEnv({
        RESEND_API_KEY: 're_test',
        MAIL_FROM: 'ADIP <noreply@example.et>',
      }),
    ).not.toThrow();
  });

  it('rejects an invalid APP_URL', () => {
    expect(() => validateEnv({ APP_URL: 'not a url' })).toThrow(/APP_URL/);
  });
});
