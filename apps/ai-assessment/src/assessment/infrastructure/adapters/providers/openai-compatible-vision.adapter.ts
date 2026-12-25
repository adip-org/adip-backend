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

export interface OpenAiCompatibleOptions {
  apiKey: string;
  model: string;
  timeoutMs: number;
  baseUrl?: string;
}

interface ChatCompletionsResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
}

/**
 * Infrastructure adapter for any OpenAI-compatible multimodal endpoint
 * (e.g. OpenRouter, OpenAI, self-hosted vLLM/Ollama gateway).
 */
export class OpenAiCompatibleVisionAdapter implements AiVisionProviderPort {
  readonly providerName = 'openai-compatible';
  readonly modelName: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly baseUrl: string;

  constructor(opts: OpenAiCompatibleOptions) {
    this.apiKey = opts.apiKey;
    this.modelName = opts.model;
    this.timeoutMs = opts.timeoutMs;
    this.baseUrl = opts.baseUrl ?? 'https://openrouter.ai/api/v1';
  }

  async analyzeCropPhoto(
    input: AnalyzeCropPhotoInput,
  ): Promise<RawAiPrediction> {
    const endpoint = `${this.baseUrl}/chat/completions`;
    const dataUrl = `data:${input.photo.mimeType};base64,${Buffer.from(input.photo.bytes).toString('base64')}`;

    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: this.modelName,
          temperature: 0.1,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: `${CROP_ASSESSMENT_PROMPT}\nCase cropId: ${input.cropId}`,
                },
                {
                  type: 'image_url',
                  image_url: { url: dataUrl },
                },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const isTimeout =
        err instanceof DOMException &&
        (err.name === 'TimeoutError' || err.name === 'AbortError');
      return failedPrediction(
        this.providerName,
        this.modelName,
        isTimeout
          ? 'AI provider timed out.'
          : 'AI provider could not be reached.',
      );
    }

    if (!res.ok) {
      return failedPrediction(
        this.providerName,
        this.modelName,
        `AI provider returned status ${res.status}.`,
      );
    }

    let payload: ChatCompletionsResponse;
    try {
      payload = (await res.json()) as ChatCompletionsResponse;
    } catch {
      return failedPrediction(
        this.providerName,
        this.modelName,
        'Invalid JSON envelope from AI provider.',
      );
    }

    const content = payload.choices?.[0]?.message?.content ?? '';
    if (!content.trim()) {
      return failedPrediction(
        this.providerName,
        this.modelName,
        'AI provider returned no assessment content.',
      );
    }

    return parseStructuredPrediction(
      content,
      this.providerName,
      this.modelName,
    );
  }
}
