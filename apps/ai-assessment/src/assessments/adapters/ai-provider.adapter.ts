import type { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import type { ProviderInput, ProviderResult } from '../domain/assessment.types';

export const AI_PROVIDER_ADAPTER = Symbol('AI_PROVIDER_ADAPTER');

export interface AiProviderAdapter {
  assess(input: ProviderInput): Promise<ProviderResult>;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_CONFIDENCE_THRESHOLD = 0.7;
const MAX_LABEL_LENGTH = 160;
const MAX_REASON_LENGTH = 160;

/**
 * Deterministic fake adapter for local development and tests ONLY.
 * Disabled when NODE_ENV=production. Never claims real model performance.
 */
export class FakeAiProviderAdapter implements AiProviderAdapter {
  readonly provider = 'fake-deterministic';
  readonly providerRevision = '0.1.0';

  assess(input: ProviderInput): Promise<ProviderResult> {
    const digest = createHash('sha256')
      .update(`${input.attemptId}:${input.cropId}`)
      .digest();
    const bucket = digest[0] % 4;
    if (bucket === 0) {
      return Promise.resolve({
        provider: this.provider,
        providerRevision: this.providerRevision,
        outcome: 'successful',
        label: 'Sample leaf spots (fake)',
        confidence: 0.85,
        reason: null,
      });
    }
    if (bucket === 1) {
      return Promise.resolve({
        provider: this.provider,
        providerRevision: this.providerRevision,
        outcome: 'uncertain',
        label: 'Sample uncertain result (fake)',
        confidence: 0.42,
        reason: 'low_confidence',
      });
    }
    if (bucket === 2) {
      return Promise.resolve({
        provider: this.provider,
        providerRevision: this.providerRevision,
        outcome: 'unsupported',
        label: null,
        confidence: null,
        reason: 'unsupported_crop',
      });
    }
    return Promise.resolve({
      provider: this.provider,
      providerRevision: this.providerRevision,
      outcome: 'failed',
      label: null,
      confidence: null,
      reason: 'fake_simulated_failure',
    });
  }
}

/** Explicit fallback when no provider is configured yet; triggers referral downstream. */
export class UnconfiguredAiProviderAdapter implements AiProviderAdapter {
  assess(): Promise<ProviderResult> {
    return Promise.resolve({
      provider: 'unconfigured',
      providerRevision: 'none',
      outcome: 'failed',
      label: null,
      confidence: null,
      reason: 'provider_not_configured',
    });
  }
}

export interface HttpAiProviderOptions {
  url: string;
  apiKey?: string;
  providerName: string;
  providerRevision: string;
  timeoutMs: number;
  confidenceThreshold: number;
}

/**
 * Calls an existing HTTP image-assessment provider (e.g. Hugging Face Inference API
 * returning `[{ label, score }]` or a JSON service returning `{ outcome?, label, confidence, reason? }`).
 * Never leaks raw vendor payloads and never fabricates confidence values.
 */
export class HttpAiProviderAdapter implements AiProviderAdapter {
  constructor(private readonly opts: HttpAiProviderOptions) {}

  async assess(input: ProviderInput): Promise<ProviderResult> {
    const headers: Record<string, string> = {
      'Content-Type': input.mime,
      Accept: 'application/json',
    };
    if (this.opts.apiKey) {
      headers.Authorization = `Bearer ${this.opts.apiKey}`;
    }

    let res: Response;
    try {
      res = await fetch(this.opts.url, {
        method: 'POST',
        headers,
        body: new Uint8Array(input.photo),
        signal: AbortSignal.timeout(this.opts.timeoutMs),
      });
    } catch (err) {
      if (isTimeoutError(err)) {
        return this.failed('provider_timeout');
      }
      return this.failed('provider_network_error');
    }

    if (!res.ok) {
      return this.failed('provider_http_error');
    }

    let payload: unknown;
    try {
      payload = await res.json();
    } catch {
      return this.failed('invalid_provider_response');
    }

    return this.normalize(payload);
  }

  private normalize(payload: unknown): ProviderResult {
    // Hugging Face Inference API shape: [{ label: string, score: number }, ...]
    if (Array.isArray(payload)) {
      const top = pickTopPrediction(payload);
      if (!top) return this.failed('invalid_provider_response');
      const outcome =
        top.score >= this.opts.confidenceThreshold ? 'successful' : 'uncertain';
      return {
        provider: this.opts.providerName,
        providerRevision: this.opts.providerRevision,
        outcome,
        label: top.label,
        confidence: top.score,
        reason: outcome === 'uncertain' ? 'low_confidence' : null,
      };
    }

    if (!isRecord(payload)) {
      return this.failed('invalid_provider_response');
    }

    const rawOutcome = payload.outcome;
    const label = sanitizeText(payload.label, MAX_LABEL_LENGTH);
    const reason = sanitizeText(payload.reason, MAX_REASON_LENGTH);
    const confidence = parseConfidence(payload.confidence);

    if (
      payload.confidence !== undefined &&
      payload.confidence !== null &&
      confidence === null
    ) {
      return this.failed('invalid_provider_response');
    }

    if (
      rawOutcome === 'unsupported' ||
      rawOutcome === 'failed' ||
      rawOutcome === 'uncertain'
    ) {
      return {
        provider: this.opts.providerName,
        providerRevision: this.opts.providerRevision,
        outcome: rawOutcome,
        label,
        confidence,
        reason:
          reason ??
          (rawOutcome === 'uncertain'
            ? 'low_confidence'
            : rawOutcome === 'unsupported'
              ? 'unsupported_crop'
              : 'provider_error'),
      };
    }

    if (rawOutcome === 'successful') {
      if (!label) return this.failed('invalid_provider_response');
      if (confidence !== null && confidence < this.opts.confidenceThreshold) {
        return {
          provider: this.opts.providerName,
          providerRevision: this.opts.providerRevision,
          outcome: 'uncertain',
          label,
          confidence,
          reason: reason ?? 'low_confidence',
        };
      }
      return {
        provider: this.opts.providerName,
        providerRevision: this.opts.providerRevision,
        outcome: 'successful',
        label,
        confidence,
        reason: null,
      };
    }

    // Generic `{ label, confidence? }` without explicit outcome
    if (rawOutcome === undefined && label) {
      if (confidence !== null && confidence < this.opts.confidenceThreshold) {
        return {
          provider: this.opts.providerName,
          providerRevision: this.opts.providerRevision,
          outcome: 'uncertain',
          label,
          confidence,
          reason: reason ?? 'low_confidence',
        };
      }
      return {
        provider: this.opts.providerName,
        providerRevision: this.opts.providerRevision,
        outcome: 'successful',
        label,
        confidence,
        reason: null,
      };
    }

    return this.failed('invalid_provider_response');
  }

  private failed(reason: string): ProviderResult {
    return {
      provider: this.opts.providerName,
      providerRevision: this.opts.providerRevision,
      outcome: 'failed',
      label: null,
      confidence: null,
      reason,
    };
  }
}

export function createAiProviderAdapter(
  config: ConfigService,
): AiProviderAdapter {
  const mode = (config.get<string>('AI_PROVIDER', '') ?? '')
    .trim()
    .toLowerCase();
  const nodeEnv = (config.get<string>('NODE_ENV', '') ?? '')
    .trim()
    .toLowerCase();

  if (!mode) {
    return new UnconfiguredAiProviderAdapter();
  }

  if (mode === 'fake') {
    if (nodeEnv === 'production') {
      throw new Error('Fake AI provider is disabled in production.');
    }
    return new FakeAiProviderAdapter();
  }

  if (mode === 'http' || mode === 'huggingface') {
    const url = (config.get<string>('AI_PROVIDER_URL', '') ?? '').trim();
    if (!url) {
      throw new Error(`AI_PROVIDER_URL is required when AI_PROVIDER=${mode}.`);
    }
    const apiKey =
      (config.get<string>('AI_API_KEY', '') ?? '').trim() || undefined;
    const providerName =
      (config.get<string>('AI_PROVIDER_NAME', '') ?? '').trim() || mode;
    const providerRevision =
      (config.get<string>('AI_PROVIDER_REVISION', '') ?? '').trim() ||
      'unversioned';
    const timeoutMs = parsePositiveInt(
      config.get<string>('AI_TIMEOUT_MS'),
      DEFAULT_TIMEOUT_MS,
    );
    const confidenceThreshold = parseThreshold(
      config.get<string>('AI_CONFIDENCE_THRESHOLD'),
      DEFAULT_CONFIDENCE_THRESHOLD,
    );
    return new HttpAiProviderAdapter({
      url,
      apiKey,
      providerName,
      providerRevision,
      timeoutMs,
      confidenceThreshold,
    });
  }

  throw new Error(`Unsupported AI_PROVIDER value: ${mode}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTimeoutError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null || !('name' in err)) {
    return false;
  }
  return err.name === 'TimeoutError' || err.name === 'AbortError';
}

function sanitizeText(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function parseConfidence(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < 0 || value > 1) return null;
  return value;
}

function pickTopPrediction(
  items: unknown[],
): { label: string; score: number } | null {
  let best: { label: string; score: number } | null = null;
  for (const item of items) {
    if (!isRecord(item)) continue;
    const label = sanitizeText(item.label, MAX_LABEL_LENGTH);
    const score = parseConfidence(item.score);
    if (!label || score === null) continue;
    if (!best || score > best.score) {
      best = { label, score };
    }
  }
  return best;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : fallback;
}

function parseThreshold(raw: string | undefined, fallback: number): number {
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 && num <= 1 ? num : fallback;
}
