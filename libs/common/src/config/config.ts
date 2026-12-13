import { ConfigModule } from '@nestjs/config';

/**
 * Global config from the environment (and the repo-root `.env` in local dev).
 * Fails at startup when a required variable is missing.
 */
export function configModule(required: string[]) {
  return ConfigModule.forRoot({
    isGlobal: true,
    envFilePath: ['.env'],
    expandVariables: true,
    validate: (env: Record<string, unknown>) => {
      const missing = required.filter(
        (key) => typeof env[key] !== 'string' || env[key].length === 0,
      );
      if (missing.length) {
        throw new Error(`Missing environment variables: ${missing.join(', ')}`);
      }
      // PEM keys are stored on one line with literal "\n" in .env files.
      for (const key of ['JWT_PRIVATE_KEY', 'JWT_PUBLIC_KEY']) {
        if (typeof env[key] === 'string') {
          env[key] = env[key].replace(/\\n/g, '\n');
        }
      }
      return env;
    },
  });
}
