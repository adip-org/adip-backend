export const ASSESSMENT_OUTCOMES = [
  'pending',
  'successful',
  'uncertain',
  'unsupported',
  'failed',
] as const;

export type AssessmentOutcome = (typeof ASSESSMENT_OUTCOMES)[number];

export interface AssessmentRequest {
  attemptId: string;
  caseId: string;
  photoId: string;
  cropId: string;
}

export interface CropPhotoData {
  bytes: Uint8Array;
  mimeType: 'image/jpeg' | 'image/png';
}

export type ProviderPredictionStatus =
  | 'classified'
  | 'uncertain'
  | 'unsupported'
  | 'failed';

export interface RawAiPrediction {
  status: ProviderPredictionStatus;
  label: string | null;
  confidence: number | null;
  reason: string | null;
  provider: string;
  model: string;
}

export interface AssessmentResult {
  outcome: AssessmentOutcome;
  label: string | null;
  confidence: number | null;
  reason: string | null;
}

export interface AssessmentRecord {
  attemptId: string;
  caseId: string;
  photoId: string;
  cropId: string;
  provider: string;
  model: string;
  result: AssessmentResult;
  createdAt: string;
}

export interface ConfidencePolicy {
  minConfidence: number;
}
