import type {
  ProviderPredictionStatus,
  RawAiPrediction,
} from '../../../domain/assessment.types';

export const CROP_ASSESSMENT_PROMPT = [
  'You are an agricultural crop-health triage assistant giving a preliminary image assessment.',
  'Inspect the provided photo and classify the visible crop issue.',
  'Respond with ONLY a single valid JSON object with these exact keys:',
  '{',
  '  "status": "classified" | "uncertain" | "unsupported",',
  '  "label": string | null,',
  '  "confidence": number | null,',
  '  "reason": string | null',
  '}',
  'Rules:',
  '- Use "unsupported" when the image is not a plant/crop, is blank, or is completely unreadable.',
  '- Use "uncertain" when you see a plant/crop but cannot identify a specific issue with high confidence.',
  '- Use "classified" when a likely disease, pest, or healthy state is clearly visible; provide a short label (2-6 words), confidence in [0, 1], and a brief preliminary reason.',
  '- Never include markdown or extra commentary outside the JSON object.',
].join('\n');

const VALID_STATUSES = new Set<ProviderPredictionStatus>([
  'classified',
  'uncertain',
  'unsupported',
  'failed',
]);

function extractJsonObject(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) return fenced[1].trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return trimmed.slice(start, end + 1);
  }
  return trimmed;
}

export function failedPrediction(
  provider: string,
  model: string,
  reason: string,
): RawAiPrediction {
  return {
    status: 'failed',
    label: null,
    confidence: null,
    reason,
    provider,
    model,
  };
}

export function parseStructuredPrediction(
  rawText: string,
  provider: string,
  model: string,
): RawAiPrediction {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonObject(rawText));
  } catch {
    return failedPrediction(provider, model, 'Malformed AI provider response.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return failedPrediction(provider, model, 'Malformed AI provider response.');
  }

  const record = parsed as Record<string, unknown>;
  const rawStatus = record.status;
  if (
    typeof rawStatus !== 'string' ||
    !VALID_STATUSES.has(rawStatus as ProviderPredictionStatus)
  ) {
    return failedPrediction(
      provider,
      model,
      'AI provider returned an invalid status.',
    );
  }

  const label = typeof record.label === 'string' ? record.label : null;
  const reason = typeof record.reason === 'string' ? record.reason : null;
  const confidence =
    typeof record.confidence === 'number' && Number.isFinite(record.confidence)
      ? record.confidence
      : null;

  return {
    status: rawStatus as ProviderPredictionStatus,
    label,
    confidence,
    reason,
    provider,
    model,
  };
}
