import { Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { InjectPool } from '@app/common';
import type {
  AssessmentRecord,
  NewAssessmentRecord,
} from './domain/assessment.types';
import type { AssessmentOutcome } from './dto/assessment.dto';

interface AssessmentRow {
  id: string;
  attempt_id: string;
  case_id: string;
  photo_id: string;
  crop_id: string;
  provider: string;
  provider_revision: string;
  outcome: AssessmentOutcome;
  label: string | null;
  confidence: number | null;
  reason: string | null;
  created_at: Date;
}

const SELECT_COLS = `
  id, attempt_id, case_id, photo_id, crop_id,
  provider, provider_revision, outcome, label,
  confidence, reason, created_at
`;

@Injectable()
export class AssessmentsRepository {
  constructor(@InjectPool() private readonly pool: Pool) {}

  async findByAttemptId(attemptId: string): Promise<AssessmentRecord | null> {
    const res = await this.pool.query<AssessmentRow>(
      `SELECT ${SELECT_COLS}
       FROM ai_assessment.assessments
       WHERE attempt_id = $1`,
      [attemptId],
    );
    return res.rows[0] ? mapRow(res.rows[0]) : null;
  }

  /**
   * Atomically inserts the assessment row keyed by unique attempt_id.
   * If a concurrent request inserted first, returns the existing stored row.
   */
  async insertOrGetExisting(
    record: NewAssessmentRecord,
  ): Promise<AssessmentRecord> {
    const inserted = await this.pool.query<AssessmentRow>(
      `INSERT INTO ai_assessment.assessments (
         id, attempt_id, case_id, photo_id, crop_id,
         provider, provider_revision, outcome, label,
         confidence, reason
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (attempt_id) DO NOTHING
       RETURNING ${SELECT_COLS}`,
      [
        record.id,
        record.attemptId,
        record.caseId,
        record.photoId,
        record.cropId,
        record.provider,
        record.providerRevision,
        record.outcome,
        record.label,
        record.confidence,
        record.reason,
      ],
    );
    if (inserted.rows[0]) {
      return mapRow(inserted.rows[0]);
    }
    const existing = await this.findByAttemptId(record.attemptId);
    if (!existing) {
      throw new Error('Assessment row disappeared after conflict.');
    }
    return existing;
  }
}

function mapRow(row: AssessmentRow): AssessmentRecord {
  return {
    id: row.id,
    attemptId: row.attempt_id,
    caseId: row.case_id,
    photoId: row.photo_id,
    cropId: row.crop_id,
    provider: row.provider,
    providerRevision: row.provider_revision,
    outcome: row.outcome,
    label: row.label,
    confidence: row.confidence === null ? null : Number(row.confidence),
    reason: row.reason,
    createdAt: row.created_at,
  };
}
