import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { InjectPool } from '@app/common';
import {
  DeviceTokensRepository,
  MAX_TOKENS_PER_USER,
  type DevicePlatform,
} from './device-tokens.repository';

@Injectable()
export class PgDeviceTokensRepository extends DeviceTokensRepository {
  constructor(@InjectPool() private readonly pool: Pool) {
    super();
  }

  async upsert(
    id: string,
    userId: string,
    token: string,
    platform: DevicePlatform,
  ): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO notifications.device_tokens (id, user_id, token, platform)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (token) DO UPDATE
           SET user_id = EXCLUDED.user_id,
               platform = EXCLUDED.platform,
               updated_at = now()`,
        [id, userId, token, platform],
      );
      await client.query(
        `DELETE FROM notifications.device_tokens
          WHERE user_id = $1
            AND id NOT IN (
              SELECT id FROM notifications.device_tokens
               WHERE user_id = $1
               ORDER BY updated_at DESC, id DESC
               LIMIT $2)`,
        [userId, MAX_TOKENS_PER_USER],
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async removeForUser(userId: string, token: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM notifications.device_tokens WHERE user_id = $1 AND token = $2`,
      [userId, token],
    );
  }

  async removeTokens(tokens: readonly string[]): Promise<void> {
    if (tokens.length === 0) return;
    await this.pool.query(
      `DELETE FROM notifications.device_tokens WHERE token = ANY($1::text[])`,
      [tokens],
    );
  }

  async tokensForUser(userId: string): Promise<string[]> {
    const { rows } = await this.pool.query<{ token: string }>(
      `SELECT token FROM notifications.device_tokens
        WHERE user_id = $1
        ORDER BY updated_at DESC, id DESC`,
      [userId],
    );
    return rows.map((r) => r.token);
  }
}
