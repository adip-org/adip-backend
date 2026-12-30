import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Pool } from 'pg';
import { DatabaseModule, PG_POOL } from './database.module';

describe('DatabaseModule pool', () => {
  it('logs the code of an idle-client error instead of crashing', async () => {
    const dynamicModule = DatabaseModule.forService('TEST_DATABASE_URL');
    const provider = (dynamicModule.providers ?? []).find(
      (p) => typeof p === 'object' && 'provide' in p && p.provide === PG_POOL,
    ) as { useFactory: (config: ConfigService) => Pool } | undefined;
    expect(provider).toBeDefined();

    const config = {
      getOrThrow: () =>
        'postgresql://adip_test:unused@127.0.0.1:5432/adip_test',
    } as unknown as ConfigService;
    const pool = provider!.useFactory(config);
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    try {
      const err = Object.assign(new Error('connection reset by peer'), {
        code: 'ECONNRESET',
      });
      // With no 'error' listener this emit would throw, which is how an
      // idle-client ECONNRESET used to kill the whole service.
      expect(() => pool.emit('error', err)).not.toThrow();
      expect(errorSpy).toHaveBeenCalledTimes(1);
      const logged = String(errorSpy.mock.calls[0][0]);
      expect(logged).toContain('ECONNRESET');
      // Code only: the raw message must not be logged.
      expect(logged).not.toContain('connection reset by peer');
    } finally {
      errorSpy.mockRestore();
      await pool.end();
    }
  });
});
