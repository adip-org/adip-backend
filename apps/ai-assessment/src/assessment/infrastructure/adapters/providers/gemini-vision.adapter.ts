import type {
  AiVisionProviderPort,
  AnalyzeCropPhotoInput,
} from '../../../application/ports/ai-vision-provider.port';
import type { RawAiPrediction } from '../../../domain/assessment.types';
import {
  CROP_ASSESSMENT_PROMPT,
  failedPrediction,
  parseStructuredPrediction,
} from './vision-prompt.helper';

export interface GeminiAdapterOptions {
  apiKey: string;
  model: string;
  fallbackModel?: string;
  timeoutMs: number;
  baseUrl?: string;
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
}

/**
 * Infrastructure adapter for Google Gemini REST API (`generateContent`).
 * Reads model, API key, and timeout from configuration without coupling domain/application layers.
 */
export class GeminiVisionAdapter implements AiVisionProviderPort {
  readonly providerName = 'gemini';
  readonly modelName: string;
  private readonly fallbackModel?: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly baseUrl: string;

  constructor(opts: GeminiAdapterOptions) {
    this.apiKey = opts.apiKey;
    this.modelName = opts.model;
    this.fallbackModel =
      opts.fallbackModel && opts.fallbackModel !== opts.model
        ? opts.fallbackModel
        : undefined;
    this.timeoutMs = opts.timeoutMs;
    this.baseUrl =
      opts.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta';
  }

  async analyzeCropPhoto(
    input: AnalyzeCropPhotoInput,
  ): Promise<RawAiPrediction> {
    const base64 = Buffer.from(input.photo.bytes).toString('base64');
    const modelsToTry = this.fallbackModel
      ? [this.modelName, this.fallbackModel]
      : [this.modelName];

    let lastFailure: RawAiPrediction | null = null;
    for (let idx = 0; idx < modelsToTry.length; idx++) {
      const activeModel = modelsToTry[idx];
      const hasFallback = idx < modelsToTry.length - 1;
      const attempt = await this.invokeModel(
        activeModel,
        input.cropId,
        input.photo.mimeType,
        base64,
        !hasFallback,
      );
      if (attempt.ok) return attempt.prediction;
      lastFailure = attempt.prediction;
      if (!hasFallback || !attempt.retryable) {
        return lastFailure;
      }
    }

    return (
      lastFailure ??
      failedPrediction(this.providerName, this.modelName, 'AI provider failed.')
    );
  }

  private async invokeModel(
    model: string,
    cropId: string,
    mimeType: string,
    base64: string,
    allowSameModelRetry: boolean,
  ): Promise<{ ok: boolean; retryable: boolean; prediction: RawAiPrediction }> {
    const endpoint = `${this.baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
    let res: Response | null = null;
    const maxAttempts = allowSameModelRetry ? 2 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': this.apiKey,
          },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: `${CROP_ASSESSMENT_PROMPT}\nCase cropId: ${cropId}`,
                  },
                  {
                    inlineData: {
                      mimeType,
                      data: base64,
                    },
                  },
                ],
              },
            ],
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: 256,
              responseMimeType: 'application/json',
            },
          }),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (err) {
        const isTimeout =
          err instanceof DOMException &&
          (err.name === 'TimeoutError' || err.name === 'AbortError');
        return {
          ok: false,
          retryable: isTimeout,
          prediction: failedPrediction(
            this.providerName,
            model,
            isTimeout
              ? 'AI provider timed out.'
              : 'AI provider could not be reached.',
          ),
        };
      }

      if (
        (res.status !== 503 && res.status !== 429) ||
        attempt + 1 >= maxAttempts
      ) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 600));
    }

    if (!res || !res.ok) {
      const status = res?.status ?? 0;
      return {
        ok: false,
        retryable: status === 503 || status === 429 || status >= 500,
        prediction: failedPrediction(
          this.providerName,
          model,
          `AI provider returned status ${status || 'unknown'}.`,
        ),
      };
    }

    let payload: GeminiResponse;
    try {
      payload = (await res.json()) as GeminiResponse;
    } catch {
      return {
        ok: false,
        retryable: false,
        prediction: failedPrediction(
          this.providerName,
          model,
          'Invalid JSON envelope from AI provider.',
        ),
      };
    }

    const text =
      payload.candidates?.[0]?.content?.parts
        ?.map((part) => part.text ?? '')
        .join('') ?? '';
    if (!text.trim()) {
      return {
        ok: false,
        retryable: false,
        prediction: failedPrediction(
          this.providerName,
          model,
          'AI provider returned no assessment content.',
        ),
      };
    }

    return {
      ok: true,
      retryable: false,
      prediction: parseStructuredPrediction(text, this.providerName, model),
    };
  }
}
