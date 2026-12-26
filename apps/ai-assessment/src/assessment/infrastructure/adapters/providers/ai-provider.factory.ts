import type { AiVisionProviderPort } from '../../../application/ports/ai-vision-provider.port';
import type { AiConfig, AiProviderName } from '../../config/ai-config';
import { DeterministicFakeVisionAdapter } from './deterministic-fake.adapter';
import { GeminiVisionAdapter } from './gemini-vision.adapter';
import { OpenAiCompatibleVisionAdapter } from './openai-compatible-vision.adapter';

type ProviderFactoryFn = (config: AiConfig) => AiVisionProviderPort;

/**
 * Registry of provider adapters. Adding a new AI vendor requires implementing
 * `AiVisionProviderPort` and registering it here without changing domain or use-case code.
 */
const PROVIDER_REGISTRY: Record<AiProviderName, ProviderFactoryFn> = {
  gemini: (cfg) =>
    new GeminiVisionAdapter({
      apiKey: cfg.apiKey,
      model: cfg.model,
      fallbackModel: cfg.fallbackModel,
      timeoutMs: cfg.timeoutMs,
      baseUrl: cfg.baseUrl,
    }),
  'openai-compatible': (cfg) =>
    new OpenAiCompatibleVisionAdapter({
      apiKey: cfg.apiKey,
      model: cfg.model,
      timeoutMs: cfg.timeoutMs,
      baseUrl: cfg.baseUrl,
    }),
  fake: (cfg) => new DeterministicFakeVisionAdapter(cfg.model),
};

export function createAiVisionProvider(config: AiConfig): AiVisionProviderPort {
  const factory = PROVIDER_REGISTRY[config.provider];
  return factory(config);
}
