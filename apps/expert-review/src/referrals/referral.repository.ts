import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { ConflictError, InjectPool, withTransaction } from '@app/common';
import { ReferralAckDto, ReferralRequestDto } from './dto/referral.dto';

@Injectable()
export class ReferralRepository {
  constructor(@InjectPool() private readonly pool: Pool) {}

  /** Insert one referral per case. A repeat of the same case returns the stored row. */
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
      const existing = await client.query<{ id: string; case_id: string }>(
        `SELECT id, case_id FROM expert_review.referrals WHERE case_id = $1`,
        [input.caseId],
      );
      if (!existing.rowCount) throw new ConflictError();
      return { id: existing.rows[0].id, caseId: existing.rows[0].case_id };
    });
  }
}
