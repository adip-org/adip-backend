import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { ConflictError, InjectPool, withTransaction } from '@app/common';
import {
  ReferralAckDto,
  ReferralRequestDto,
  ReferralStateDto,
} from './dto/referral.dto';

@Injectable()
export class ReferralRepository {
  constructor(@InjectPool() private readonly pool: Pool) {}

  /**
   * Insert one referral per case. A repeat of the same case returns the
   * stored row, except a clearer-photo resubmission (CR-006): if the
   * referral was answered with request_clearer_photo, it reopens so the
   * worker sees the new photo in the open queue.
   */
  async createOrGet(input: ReferralRequestDto): Promise<ReferralAckDto> {
    return withTransaction(this.pool, async (client) => {
      const inserted = await client.query<{ id: string; case_id: string }>(
        `INSERT INTO expert_review.referrals
           (id, case_id, farmer_id, woreda_id, reason, status)
         VALUES ($1, $2, $3, $4, btrim($5), 'open')
         ON CONFLICT (case_id) DO NOTHING
         RETURNING id, case_id`,
        [
          randomUUID(),
          input.caseId,
          input.farmerId,
          input.woredaId,
          input.reason,
        ],
      );
      if (inserted.rowCount) {
        return { id: inserted.rows[0].id, caseId: inserted.rows[0].case_id };
      }
      if (input.reason.trim() === 'clearer_photo_submitted') {
        const reopened = await client.query<{ id: string; case_id: string }>(
          `UPDATE expert_review.referrals r
           SET status = 'open', answered_at = NULL, reason = btrim($2)
           WHERE r.case_id = $1 AND r.status = 'answered'
             AND (
               SELECT p.action FROM expert_review.replies p
               WHERE p.referral_id = r.id
               ORDER BY p.created_at DESC, p.id DESC
               LIMIT 1
             ) = 'request_clearer_photo'
           RETURNING r.id, r.case_id`,
          [input.caseId, input.reason],
        );
        if (reopened.rowCount) {
          return {
            id: reopened.rows[0].id,
            caseId: reopened.rows[0].case_id,
          };
        }
      }
      const existing = await client.query<{ id: string; case_id: string }>(
        `SELECT id, case_id FROM expert_review.referrals WHERE case_id = $1`,
        [input.caseId],
      );
      if (!existing.rowCount) throw new ConflictError();
      return { id: existing.rows[0].id, caseId: existing.rows[0].case_id };
    });
  }

  /** CR-007: state of the referral for a case (exists=false when none). */
  async stateForCase(caseId: string): Promise<ReferralStateDto> {
    const { rows } = await this.pool.query<{
      status: 'open' | 'answered' | 'cancelled';
      opened_at: Date | null;
    }>(
      `SELECT status, opened_at FROM expert_review.referrals
       WHERE case_id = $1`,
      [caseId],
    );
    if (!rows.length) return { exists: false, status: null, opened: false };
    return {
      exists: true,
      status: rows[0].status,
      opened: rows[0].opened_at !== null,
    };
  }

  /**
   * CR-007: cancel the referral for a case the farmer is deleting. Atomic:
   * the UPDATE only lands while the referral is open and unopened, so a
   * worker opening it concurrently either wins (cancel then conflicts) or
   * loses (their open then sees a cancelled referral). Idempotent when
   * there is no referral or it is already cancelled.
   */
  async cancelForCase(caseId: string): Promise<ReferralStateDto> {
    const updated = await this.pool.query<{
      status: 'cancelled';
      opened_at: Date | null;
    }>(
      `UPDATE expert_review.referrals
       SET status = 'cancelled'
       WHERE case_id = $1 AND status = 'open' AND opened_at IS NULL
       RETURNING status, opened_at`,
      [caseId],
    );
    if (updated.rowCount) {
      return { exists: true, status: 'cancelled', opened: false };
    }
    const state = await this.stateForCase(caseId);
    if (!state.exists || state.status === 'cancelled') return state;
    throw new ConflictError(
      'An extension worker has already opened this report, so it can no longer be changed or deleted.',
    );
  }
}
