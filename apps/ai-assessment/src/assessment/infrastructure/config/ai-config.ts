import { ConfigService } from '@nestjs/config';

export const AI_CONFIG = Symbol('AI_CONFIG');

export const SUPPORTED_AI_PROVIDERS = [
  'gemini',
  'openai-compatible',
  'fake',
] as const;

export type AiProviderName = (typeof SUPPORTED_AI_PROVIDERS)[number];

export interface AiConfig {
  provider: AiProviderName;
  model: string;
  fallbackModel?: string;
  timeoutMs: number;
  apiKey: string;
  baseUrl?: string;
  minConfidence: number;
}

export function isSupportedAiProvider(value: string): value is AiProviderName {
  return (SUPPORTED_AI_PROVIDERS as readonly string[]).includes(value);
}

/**
 * Loads and validates AI provider settings from Nest ConfigService at startup.
 */
export function loadAiConfig(config: ConfigService): AiConfig {
  const providerRaw = (config.get<string>('AI_PROVIDER') ?? '')
    .trim()
    .toLowerCase();
  if (!isSupportedAiProvider(providerRaw)) {
    throw new Error(
      `Invalid AI_PROVIDER "${providerRaw}". Supported providers: ${SUPPORTED_AI_PROVIDERS.join(', ')}`,
    );
  }

  const model = (config.get<string>('AI_MODEL') ?? '').trim();
  if (!model) {
    throw new Error('Missing or empty AI_MODEL environment variable.');
  }

  const timeoutRaw = (config.get<string>('AI_TIMEOUT_MS') ?? '').trim();
  const timeoutMs = Number(timeoutRaw);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120000) {
    throw new Error(
      `Invalid AI_TIMEOUT_MS "${timeoutRaw}". Expected integer milliseconds between 1000 and 120000.`,
    );
  }

  const apiKey = (config.get<string>('AI_API_KEY') ?? '').trim();
  if (providerRaw !== 'fake' && !apiKey) {
    throw new Error('Missing or empty AI_API_KEY environment variable.');
  }

  const fallbackModelRaw = (
    config.get<string>('AI_FALLBACK_MODEL') ?? ''
  ).trim();
  const fallbackModel = fallbackModelRaw || undefined;

  const baseUrlRaw = (config.get<string>('AI_BASE_URL') ?? '').trim();
  const baseUrl = baseUrlRaw ? baseUrlRaw.replace(/\/+$/, '') : undefined;

  const minConfRaw = (config.get<string>('AI_MIN_CONFIDENCE') ?? '').trim();
  const minConfidence = minConfRaw ? Number(minConfRaw) : 0.6;
  if (
    !Number.isFinite(minConfidence) ||
    minConfidence < 0 ||
    minConfidence > 1
  ) {
    throw new Error(
      `Invalid AI_MIN_CONFIDENCE "${minConfRaw}". Expected number between 0 and 1.`,
    );
  }

  return {
    provider: providerRaw,
    model,
    fallbackModel,
    timeoutMs,
    apiKey,
    baseUrl,
    minConfidence,
  };
}
