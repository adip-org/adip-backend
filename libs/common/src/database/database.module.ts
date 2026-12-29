import {
  DynamicModule,
  Global,
  Inject,
  Logger,
  Module,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool, PoolClient } from 'pg';

export const PG_POOL = Symbol('PG_POOL');
export const InjectPool = () => Inject(PG_POOL);

class PoolCloser implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}
  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}

/**
 * One pg Pool per service, from the env var named in `urlEnv`
 * (e.g. AUTH_DATABASE_URL). Inject it only into repositories.
 */
@Global()
@Module({})
export class DatabaseModule {
  static forService(urlEnv: string): DynamicModule {
    return {
      module: DatabaseModule,
      providers: [
        {
          provide: PG_POOL,
          inject: [ConfigService],
          useFactory: (config: ConfigService) => {
            const pool = new Pool({
              connectionString: config.getOrThrow<string>(urlEnv),
              max: 10,
              idleTimeoutMillis: 30_000,
              connectionTimeoutMillis: 5_000,
            });
            // An idle client error (e.g. PostgreSQL restart, ECONNRESET)
            // is emitted on the pool; without a listener Node treats it as
            // an uncaught exception and the service dies. Log the error
            // code only: never the message, which can carry connection
            // details. The pool discards the dead client itself.
            pool.on('error', (err) => {
              const code = (err as NodeJS.ErrnoException).code ?? 'unknown';
              new Logger('Database').error(
                `Idle PostgreSQL client error (${code}); pool will reconnect`,
              );
            });
            return pool;
          },
        },
        PoolCloser,
      ],
      exports: [PG_POOL],
    };
  }
}

/** Run `work` in one transaction on one checked-out client. */
export async function withTransaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
