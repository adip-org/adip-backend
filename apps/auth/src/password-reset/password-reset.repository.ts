import { Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { InjectPool } from '@app/common';

export interface ResetChallenge {
  phoneHash: string;
  userId: string | null;
  vc: string | null;
  expiresAt: Date | null;
  attempts: number;
  requestCount: number;
  windowStartedAt: Date;
  lastRequestedAt: Date;
}

interface ChallengeRow {
  phone_hash: string;
  user_id: string | null;
  vc: string | null;
  expires_at: Date | null;
  attempts: number;
  request_count: number;
  window_started_at: Date;
  last_requested_at: Date;
}

/**
 * auth.password_reset_challenges: one row per phone (keyed by SHA-256 of
 * the normalized number, so the table itself is not a phone list).
 * Rows exist for unregistered numbers too, so rate limiting and timing
 * do not reveal whether a phone is registered. The OTP code itself is
 * never stored; only AfroMessage's verification id (`vc`).
 */
@Injectable()
export class PasswordResetRepository {
  constructor(@InjectPool() private readonly pool: Pool) {}

  async find(phoneHash: string): Promise<ResetChallenge | null> {
    const { rows } = await this.pool.query<ChallengeRow>(
      `SELECT phone_hash, user_id, vc, expires_at, attempts, request_count,
              window_started_at, last_requested_at
         FROM auth.password_reset_challenges
        WHERE phone_hash = $1`,
      [phoneHash],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      phoneHash: row.phone_hash,
      userId: row.user_id,
      vc: row.vc,
      expiresAt: row.expires_at,
      attempts: row.attempts,
      requestCount: row.request_count,
      windowStartedAt: row.window_started_at,
      lastRequestedAt: row.last_requested_at,
    };
  }

  /** Records a request (and the challenge, when one was sent). */
  async save(challenge: ResetChallenge): Promise<void> {
    await this.pool.query(
      `INSERT INTO auth.password_reset_challenges
         (phone_hash, user_id, vc, expires_at, attempts, request_count,
          window_started_at, last_requested_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
       ON CONFLICT (phone_hash) DO UPDATE SET
         user_id = EXCLUDED.user_id,
         vc = EXCLUDED.vc,
         expires_at = EXCLUDED.expires_at,
         attempts = EXCLUDED.attempts,
         request_count = EXCLUDED.request_count,
         window_started_at = EXCLUDED.window_started_at,
         last_requested_at = EXCLUDED.last_requested_at,
         updated_at = now()`,
      [
        challenge.phoneHash,
        challenge.userId,
        challenge.vc,
        challenge.expiresAt,
        challenge.attempts,
        challenge.requestCount,
        challenge.windowStartedAt,
        challenge.lastRequestedAt,
      ],
    );
  }

  /**
   * Uses up one confirm attempt in a single statement, before the code is
   * checked, so parallel guesses cannot pass the limit. False when the
   * attempts are used up (or the challenge is gone).
   */
  async reserveAttempt(phoneHash: string, max: number): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE auth.password_reset_challenges
          SET attempts = attempts + 1, updated_at = now()
        WHERE phone_hash = $1 AND attempts < $2`,
      [phoneHash, max],
    );
    return rowCount === 1;
  }

  async clear(phoneHash: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM auth.password_reset_challenges WHERE phone_hash = $1`,
      [phoneHash],
    );
  }
}
