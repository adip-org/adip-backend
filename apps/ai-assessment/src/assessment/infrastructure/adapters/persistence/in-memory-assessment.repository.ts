import { ConflictError } from '@app/common';
import type { AssessmentRepositoryPort } from '../../../application/ports/assessment-repository.port';
import type { AssessmentRecord } from '../../../domain/assessment.types';

/**
 * In-memory persistence adapter used when no AI_DATABASE_URL is configured.
 * Enforces unique attemptId semantics with payload conflict detection.
 */
export class InMemoryAssessmentRepository implements AssessmentRepositoryPort {
  private readonly records = new Map<string, AssessmentRecord>();

  findByAttemptId(attemptId: string): Promise<AssessmentRecord | null> {
    return Promise.resolve(this.records.get(attemptId) ?? null);
  }

  save(record: AssessmentRecord): Promise<AssessmentRecord> {
    const existing = this.records.get(record.attemptId);
    if (existing) {
      if (
        existing.caseId !== record.caseId ||
        existing.photoId !== record.photoId ||
        existing.cropId !== record.cropId
      ) {
        return Promise.reject(
          new ConflictError('Attempt ID reused with different case metadata.'),
        );
      }
      return Promise.resolve(existing);
    }
    this.records.set(record.attemptId, record);
    return Promise.resolve(record);
  }
}
