type EnvConfig = Record<string, unknown>;

const CLOUDINARY_KEYS = [
  'CLOUDINARY_CLOUD_NAME',
  'CLOUDINARY_API_KEY',
  'CLOUDINARY_API_SECRET',
] as const;

function present(config: EnvConfig, key: string): boolean {
  const value = config[key];
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Validates environment variables at boot.
 *
 * Provider credentials are optional as a group so the app (and tests) can
 * boot without real Cloudinary/Resend accounts; the corresponding service
 * throws a clear error if it is used while unconfigured. A partially
 * configured provider is a boot-time error, since that is always a mistake.
 */
export function validateEnv(config: EnvConfig): EnvConfig {
  const validated: EnvConfig = { ...config };

  const port = config.PORT ?? '3000';
  const portNumber = Number(port);
  if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
    throw new Error('PORT must be a valid TCP port (1-65535)');
  }
  validated.PORT = portNumber;

  const cloudinarySet = CLOUDINARY_KEYS.filter((key) => present(config, key));
  if (
    cloudinarySet.length > 0 &&
    cloudinarySet.length < CLOUDINARY_KEYS.length
  ) {
    const missing = CLOUDINARY_KEYS.filter((key) => !present(config, key));
    throw new Error(
      `Cloudinary is partially configured; missing: ${missing.join(', ')}`,
    );
  }

  if (present(config, 'RESEND_API_KEY') !== present(config, 'MAIL_FROM')) {
    throw new Error(
      'RESEND_API_KEY and MAIL_FROM must be set together (or both left unset)',
    );
  }

  if (present(config, 'APP_URL')) {
    try {
      new URL(String(config.APP_URL));
    } catch {
      throw new Error('APP_URL must be a valid URL');
    }
  }

  return validated;
}
