import type { AssessmentRecord } from '../../domain/assessment.types';

export const ASSESSMENT_REPOSITORY = Symbol('ASSESSMENT_REPOSITORY');

/**
 * Output port for persisting and deduplicating assessment attempts by attemptId.
 */
export interface AssessmentRepositoryPort {
  findByAttemptId(attemptId: string): Promise<AssessmentRecord | null>;
  save(record: AssessmentRecord): Promise<AssessmentRecord>;
}
