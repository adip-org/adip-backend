import type { AssessmentOutcome } from '../dto/assessment.dto';

export interface AssessmentRecord {
  id: string;
  attemptId: string;
  caseId: string;
  photoId: string;
  cropId: string;
  provider: string;
  providerRevision: string;
  outcome: AssessmentOutcome;
  label: string | null;
  confidence: number | null;
  reason: string | null;
  createdAt: Date;
}

export interface NewAssessmentRecord {
  id: string;
  attemptId: string;
  caseId: string;
  photoId: string;
  cropId: string;
  provider: string;
  providerRevision: string;
  outcome: AssessmentOutcome;
  label: string | null;
  confidence: number | null;
  reason: string | null;
}

export interface PhotoPayload {
  buffer: Buffer;
  mime: 'image/jpeg' | 'image/png';
}

export interface ProviderInput {
  photo: Buffer;
  mime: 'image/jpeg' | 'image/png';
  cropId: string;
  attemptId: string;
}

export interface ProviderResult {
  provider: string;
  providerRevision: string;
  outcome: Exclude<AssessmentOutcome, 'pending'>;
  label: string | null;
  confidence: number | null;
  reason: string | null;
}
