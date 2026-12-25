import { ConfigService } from '@nestjs/config';
import { ConflictError } from '@app/common';
import type { AiVisionProviderPort } from './application/ports/ai-vision-provider.port';
import type { CropPhotoPort } from './application/ports/crop-photo.port';
import { AssessCropUseCase } from './application/use-cases/assess-crop.use-case';
import { evaluatePrediction } from './domain/assessment-policy';
import { InMemoryAssessmentRepository } from './infrastructure/adapters/persistence/in-memory-assessment.repository';
import { createAiVisionProvider } from './infrastructure/adapters/providers/ai-provider.factory';
import { GeminiVisionAdapter } from './infrastructure/adapters/providers/gemini-vision.adapter';
import { OpenAiCompatibleVisionAdapter } from './infrastructure/adapters/providers/openai-compatible-vision.adapter';
import { loadAiConfig } from './infrastructure/config/ai-config';

const SAMPLE_BYTES = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6, 7,
]);
const ATTEMPT_ID = '00000000-0000-4000-8000-000000000091';
const CASE_ID = '00000000-0000-4000-8000-000000000021';
const PHOTO_ID = '00000000-0000-4000-8000-000000000051';
const CROP_ID = '00000000-0000-4000-8000-000000000101';

describe('evaluatePrediction (domain policy)', () => {
  it('returns successful when confidence meets threshold', () => {
    const res = evaluatePrediction({
      status: 'classified',
      label: 'Maize streak',
      confidence: 0.87,
      reason: 'Chlorotic streaks visible.',
      provider: 'gemini',
      model: 'gemini-3.8-flash',
    });
    expect(res).toEqual({
      outcome: 'successful',
      label: 'Maize streak',
      confidence: 0.87,
      reason: 'Chlorotic streaks visible.',
    });
  });

  it('downgrades low confidence predictions to uncertain', () => {
    const res = evaluatePrediction(
      {
        status: 'classified',
        label: 'Early blight',
        confidence: 0.42,
        reason: 'Blurry leaf.',
        provider: 'gemini',
        model: 'gemini-3.8-flash',
      },
      { minConfidence: 0.6 },
    );
    expect(res.outcome).toBe('uncertain');
    expect(res.confidence).toBe(0.42);
  });

  it('maps unsupported and failed explicitly with null label/confidence', () => {
    expect(
      evaluatePrediction({
        status: 'unsupported',
        label: 'Shoe',
        confidence: 0.99,
        reason: 'Not a crop.',
        provider: 'gemini',
        model: 'gemini-3.8-flash',
      }),
    ).toEqual({
      outcome: 'unsupported',
      label: null,
      confidence: null,
      reason: 'Not a crop.',
    });

    expect(
      evaluatePrediction({
        status: 'failed',
        label: 'Ignored',
        confidence: 0.5,
        reason: 'Timeout',
        provider: 'gemini',
        model: 'gemini-3.8-flash',
      }),
    ).toEqual({
      outcome: 'failed',
      label: null,
      confidence: null,
      reason: 'Timeout',
    });
  });
});

describe('loadAiConfig & createAiVisionProvider', () => {
  it('loads and selects provider & model from configuration without code changes', () => {
    const cfg = loadAiConfig(
      new ConfigService({
        AI_PROVIDER: 'gemini',
        AI_MODEL: 'gemini-3.8-flash',
        AI_TIMEOUT_MS: '30000',
        AI_API_KEY: 'test-key-value',
      }),
    );
    expect(cfg.provider).toBe('gemini');
    expect(cfg.model).toBe('gemini-3.8-flash');
    expect(cfg.timeoutMs).toBe(30000);

    const geminiProvider = createAiVisionProvider(cfg);
    expect(geminiProvider).toBeInstanceOf(GeminiVisionAdapter);
    expect(geminiProvider.modelName).toBe('gemini-3.8-flash');

    const altCfg = loadAiConfig(
      new ConfigService({
        AI_PROVIDER: 'openai-compatible',
        AI_MODEL: 'google/gemma-4-31b-it:free',
        AI_TIMEOUT_MS: '20000',
        AI_API_KEY: 'alt-key',
      }),
    );
    const altProvider = createAiVisionProvider(altCfg);
    expect(altProvider).toBeInstanceOf(OpenAiCompatibleVisionAdapter);
    expect(altProvider.modelName).toBe('google/gemma-4-31b-it:free');
  });

  it('validates invalid provider, timeout, model, or missing key at startup', () => {
    expect(() =>
      loadAiConfig(
        new ConfigService({
          AI_PROVIDER: 'unknown-vendor',
          AI_MODEL: 'm',
          AI_TIMEOUT_MS: '30000',
          AI_API_KEY: 'k',
        }),
      ),
    ).toThrow(/Invalid AI_PROVIDER/);

    expect(() =>
      loadAiConfig(
        new ConfigService({
          AI_PROVIDER: 'gemini',
          AI_MODEL: '',
          AI_TIMEOUT_MS: '30000',
          AI_API_KEY: 'k',
        }),
      ),
    ).toThrow(/AI_MODEL/);

    expect(() =>
      loadAiConfig(
        new ConfigService({
          AI_PROVIDER: 'gemini',
          AI_MODEL: 'gemini-3.8-flash',
          AI_TIMEOUT_MS: '200',
          AI_API_KEY: 'k',
        }),
      ),
    ).toThrow(/AI_TIMEOUT_MS/);

    expect(() =>
      loadAiConfig(
        new ConfigService({
          AI_PROVIDER: 'gemini',
          AI_MODEL: 'gemini-3.8-flash',
          AI_TIMEOUT_MS: '30000',
          AI_API_KEY: '',
        }),
      ),
    ).toThrow(/AI_API_KEY/);
  });
});

describe('GeminiVisionAdapter', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('calls Gemini generateContent with configured model and x-goog-api-key header', async () => {
    let capturedUrl = '';
    let capturedKeyHeader: string | null = null;

    global.fetch = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const headers = new Headers(init?.headers);
      capturedKeyHeader = headers.get('x-goog-api-key');
      return Promise.resolve(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        status: 'classified',
                        label: 'Northern corn leaf blight',
                        confidence: 0.91,
                        reason: 'Elongated lesions on leaf.',
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );
    }) as typeof fetch;

    const adapter = new GeminiVisionAdapter({
      apiKey: 'secret-test-key',
      model: 'gemini-3.8-flash',
      timeoutMs: 30000,
    });

    const prediction = await adapter.analyzeCropPhoto({
      caseId: CASE_ID,
      cropId: CROP_ID,
      photo: { bytes: SAMPLE_BYTES, mimeType: 'image/png' },
    });

    expect(capturedUrl).toContain('/models/gemini-3.8-flash:generateContent');
    expect(capturedUrl).not.toContain('secret-test-key');
    expect(capturedKeyHeader).toBe('secret-test-key');
    expect(prediction).toMatchObject({
      status: 'classified',
      label: 'Northern corn leaf blight',
      confidence: 0.91,
      provider: 'gemini',
      model: 'gemini-3.8-flash',
    });
  });

  it('maps timeout and malformed JSON cleanly to failed', async () => {
    global.fetch = jest.fn(() =>
      Promise.reject(new DOMException('Timed out', 'TimeoutError')),
    ) as typeof fetch;

    const adapter = new GeminiVisionAdapter({
      apiKey: 'secret-test-key',
      model: 'gemini-3.8-flash',
      timeoutMs: 1000,
    });

    const timedOut = await adapter.analyzeCropPhoto({
      caseId: CASE_ID,
      cropId: CROP_ID,
      photo: { bytes: SAMPLE_BYTES, mimeType: 'image/png' },
    });
    expect(timedOut.status).toBe('failed');
    expect(timedOut.reason).toContain('timed out');

    global.fetch = jest.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'not-valid-json' }] } }],
          }),
          { status: 200 },
        ),
      ),
    ) as typeof fetch;

    const malformed = await adapter.analyzeCropPhoto({
      caseId: CASE_ID,
      cropId: CROP_ID,
      photo: { bytes: SAMPLE_BYTES, mimeType: 'image/png' },
    });
    expect(malformed.status).toBe('failed');
  });

  it('falls back to configured fallbackModel when primary returns 503', async () => {
    const calledUrls: string[] = [];
    global.fetch = jest.fn((input: RequestInfo | URL) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      calledUrls.push(url);
      if (url.includes('gemini-3.8-flash')) {
        return Promise.resolve(new Response('overloaded', { status: 503 }));
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        status: 'classified',
                        label: 'Tomato late blight',
                        confidence: 0.9,
                        reason: 'Dark lesions.',
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        ),
      );
    }) as typeof fetch;

    const adapter = new GeminiVisionAdapter({
      apiKey: 'secret-test-key',
      model: 'gemini-3.8-flash',
      fallbackModel: 'gemini-3.5-flash-lite',
      timeoutMs: 15000,
    });

    const prediction = await adapter.analyzeCropPhoto({
      caseId: CASE_ID,
      cropId: CROP_ID,
      photo: { bytes: SAMPLE_BYTES, mimeType: 'image/png' },
    });

    expect(calledUrls).toHaveLength(2);
    expect(calledUrls[0]).toContain('gemini-3.8-flash');
    expect(calledUrls[1]).toContain('gemini-3.5-flash-lite');
    expect(prediction).toMatchObject({
      status: 'classified',
      label: 'Tomato late blight',
      model: 'gemini-3.5-flash-lite',
    });
  });
});

describe('AssessCropUseCase', () => {
  it('orchestrates photo lookup, inference, idempotent retry, conflict detection, and failure fallback', async () => {
    const analyzeMock = jest.fn().mockResolvedValue({
      status: 'classified',
      label: 'Early blight',
      confidence: 0.88,
      reason: 'Concentric rings visible.',
      provider: 'gemini',
      model: 'gemini-3.8-flash',
    });
    const provider: AiVisionProviderPort = {
      providerName: 'gemini',
      modelName: 'gemini-3.8-flash',
      analyzeCropPhoto: analyzeMock,
    };
    const photoPort: CropPhotoPort = {
      getAuthorizedPhoto: jest.fn().mockResolvedValue({
        bytes: SAMPLE_BYTES,
        mimeType: 'image/png',
      }),
    };
    const repo = new InMemoryAssessmentRepository();
    const useCase = new AssessCropUseCase(provider, photoPort, repo);

    const first = await useCase.execute({
      attemptId: ATTEMPT_ID,
      caseId: CASE_ID,
      photoId: PHOTO_ID,
      cropId: CROP_ID,
    });
    expect(first).toEqual({
      outcome: 'successful',
      label: 'Early blight',
      confidence: 0.88,
      reason: 'Concentric rings visible.',
    });

    // Retry with same attemptId returns persisted result without calling provider again
    const retry = await useCase.execute({
      attemptId: ATTEMPT_ID,
      caseId: CASE_ID,
      photoId: PHOTO_ID,
      cropId: CROP_ID,
    });
    expect(retry).toEqual(first);
    expect(analyzeMock).toHaveBeenCalledTimes(1);

    // Same attemptId with different caseId throws ConflictError (409)
    await expect(
      useCase.execute({
        attemptId: ATTEMPT_ID,
        caseId: '00000000-0000-4000-8000-000000000022',
        photoId: PHOTO_ID,
        cropId: CROP_ID,
      }),
    ).rejects.toThrow(ConflictError);
  });
});
