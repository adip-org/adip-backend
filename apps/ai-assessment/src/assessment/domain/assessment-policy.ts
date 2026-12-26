import type {
  AssessmentResult,
  ConfidencePolicy,
  RawAiPrediction,
} from './assessment.types';

export const DEFAULT_CONFIDENCE_POLICY: ConfidencePolicy = {
  minConfidence: 0.6,
};

function normalizeText(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function clampConfidence(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return Number(value.toFixed(4));
}

/**
 * Maps a raw provider prediction into the contract `AssessmentResult`
 * enforcing confidence thresholds and explicit uncertain/unsupported/failed states.
 */
export function evaluatePrediction(
  prediction: RawAiPrediction,
  policy: ConfidencePolicy = DEFAULT_CONFIDENCE_POLICY,
): AssessmentResult {
  const label = normalizeText(prediction.label);
  const reason = normalizeText(prediction.reason);
  const confidence = clampConfidence(prediction.confidence);

  if (prediction.status === 'failed') {
    return {
      outcome: 'failed',
      label: null,
      confidence: null,
      reason: reason ?? 'AI provider failed to assess the photo.',
    };
  }

  if (prediction.status === 'unsupported') {
    return {
      outcome: 'unsupported',
      label: null,
      confidence: null,
      reason: reason ?? 'Image does not show a supported crop issue.',
    };
  }

  if (
    prediction.status === 'uncertain' ||
    !label ||
    confidence === null ||
    confidence < policy.minConfidence
  ) {
    return {
      outcome: 'uncertain',
      label,
      confidence,
      reason: reason ?? 'Low confidence preliminary result.',
    };
  }

  return {
    outcome: 'successful',
    label,
    confidence,
    reason,
  };
}
