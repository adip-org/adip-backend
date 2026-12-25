import type { OnModuleDestroy } from '@nestjs/common';
import { Pool } from 'pg';
import { ConflictError } from '@app/common';
import type { AssessmentRepositoryPort } from '../../../application/ports/assessment-repository.port';
import type {
  AssessmentOutcome,
  AssessmentRecord,
} from '../../../domain/assessment.types';

interface AssessmentRow {
  attempt_id: string;
  case_id: string;
  photo_id: string;
  crop_id: string;
  provider: string;
  model: string;
  outcome: AssessmentOutcome;
  label: string | null;
  confidence: string | number | null;
  reason: string | null;
  created_at: Date;
}

function mapRow(row: AssessmentRow): AssessmentRecord {
  return {
    attemptId: row.attempt_id,
    caseId: row.case_id,
    photoId: row.photo_id,
    cropId: row.crop_id,
    provider: row.provider,
    model: row.model,
    result: {
      outcome: row.outcome,
      label: row.label,
      confidence: row.confidence === null ? null : Number(row.confidence),
      reason: row.reason,
    },
    createdAt: row.created_at.toISOString(),
  };
}

/**
 * PostgreSQL adapter for ai_assessment.assessments (enabled when AI_DATABASE_URL is set).
 */
export class PgAssessmentRepository
  implements AssessmentRepositoryPort, OnModuleDestroy
{
  private readonly pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString });
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  async findByAttemptId(attemptId: string): Promise<AssessmentRecord | null> {
    const { rows } = await this.pool.query<AssessmentRow>(
      `SELECT attempt_id, case_id, photo_id, crop_id, provider, model,
              outcome, label, confidence, reason, created_at
         FROM ai_assessment.assessments
        WHERE attempt_id = $1`,
      [attemptId],
    );
    return rows[0] ? mapRow(rows[0]) : null;
  }

  async save(record: AssessmentRecord): Promise<AssessmentRecord> {
    const inserted = await this.pool.query<AssessmentRow>(
      `INSERT INTO ai_assessment.assessments
         (attempt_id, case_id, photo_id, crop_id, provider, model, outcome, label, confidence, reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (attempt_id) DO NOTHING
       RETURNING attempt_id, case_id, photo_id, crop_id, provider, model,
                 outcome, label, confidence, reason, created_at`,
      [
        record.attemptId,
        record.caseId,
        record.photoId,
        record.cropId,
        record.provider,
        record.model,
        record.result.outcome,
        record.result.label,
        record.result.confidence,
        record.result.reason,
      ],
    );

    if (inserted.rows[0]) {
      return mapRow(inserted.rows[0]);
    }

    const existing = await this.findByAttemptId(record.attemptId);
    if (!existing) {
      throw new Error('Failed to load existing assessment after conflict.');
    }
    if (
      existing.caseId !== record.caseId ||
      existing.photoId !== record.photoId ||
      existing.cropId !== record.cropId
    ) {
      throw new ConflictError(
        'Attempt ID reused with different case metadata.',
      );
    }
    return existing;
  }
}
