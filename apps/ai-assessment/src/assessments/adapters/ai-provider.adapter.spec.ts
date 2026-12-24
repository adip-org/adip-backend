import {
  FakeAiProviderAdapter,
  HttpAiProviderAdapter,
  UnconfiguredAiProviderAdapter,
  createAiProviderAdapter,
} from './ai-provider.adapter';
import type { ProviderInput } from '../domain/assessment.types';
import { ConfigService } from '@nestjs/config';

const input: ProviderInput = {
  photo: Buffer.from('synthetic-image-bytes'),
  mime: 'image/jpeg',
  cropId: '00000000-0000-4000-8000-000000000101',
  attemptId: '00000000-0000-4000-8000-000000000301',
};

describe('AI provider adapters', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  describe('FakeAiProviderAdapter', () => {
    it('returns deterministic normalized output for the same attemptId', async () => {
      const adapter = new FakeAiProviderAdapter();
      const first = await adapter.assess(input);
      const second = await adapter.assess(input);
      expect(first).toEqual(second);
      expect(first.provider).toBe('fake-deterministic');
      expect(['successful', 'uncertain', 'unsupported', 'failed']).toContain(
        first.outcome,
      );
    });

    it('is rejected when NODE_ENV=production', () => {
      const config = new ConfigService({
        AI_PROVIDER: 'fake',
        NODE_ENV: 'production',
      });
      expect(() => createAiProviderAdapter(config)).toThrow(
        /Fake AI provider is disabled in production/,
      );
    });
  });

  describe('UnconfiguredAiProviderAdapter', () => {
    it('returns failed outcome with provider_not_configured reason', async () => {
      const adapter = new UnconfiguredAiProviderAdapter();
      expect(await adapter.assess(input)).toEqual({
        provider: 'unconfigured',
        providerRevision: 'none',
        outcome: 'failed',
        label: null,
        confidence: null,
        reason: 'provider_not_configured',
      });
    });
  });

  describe('HttpAiProviderAdapter', () => {
    const baseOpts = {
      url: 'https://provider.example/predict',
      apiKey: 'test-key-secret',
      providerName: 'hf-plant-disease',
      providerRevision: '2026-12-01',
      timeoutMs: 1000,
      confidenceThreshold: 0.7,
    };

    it('normalizes Hugging Face array output above threshold to successful', async () => {
      global.fetch = jest.fn().mockResolvedValue(
        new Response(
          JSON.stringify([
            { label: 'Corn_Common_Rust', score: 0.86 },
            { label: 'Healthy', score: 0.14 },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );

      const res = await new HttpAiProviderAdapter(baseOpts).assess(input);
      expect(res).toEqual({
        provider: 'hf-plant-disease',
        providerRevision: '2026-12-01',
        outcome: 'successful',
        label: 'Corn_Common_Rust',
        confidence: 0.86,
        reason: null,
      });
    });

    it('maps Hugging Face output below threshold to uncertain', async () => {
      global.fetch = jest.fn().mockResolvedValue(
        new Response(JSON.stringify([{ label: 'Leaf_Blight', score: 0.45 }]), {
          status: 200,
        }),
      );

      const res = await new HttpAiProviderAdapter(baseOpts).assess(input);
      expect(res).toEqual({
        provider: 'hf-plant-disease',
        providerRevision: '2026-12-01',
        outcome: 'uncertain',
        label: 'Leaf_Blight',
        confidence: 0.45,
        reason: 'low_confidence',
      });
    });

    it('supports generic JSON object without fabricating missing confidence', async () => {
      global.fetch = jest.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            outcome: 'successful',
            label: 'Tomato early blight',
            confidence: null,
            vendorDebug: 'must-not-leak',
          }),
          { status: 200 },
        ),
      );

      const res = await new HttpAiProviderAdapter(baseOpts).assess(input);
      expect(res).toEqual({
        provider: 'hf-plant-disease',
        providerRevision: '2026-12-01',
        outcome: 'successful',
        label: 'Tomato early blight',
        confidence: null,
        reason: null,
      });
      expect('vendorDebug' in res).toBe(false);
    });

    it('preserves explicit unsupported outcome', async () => {
      global.fetch = jest.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            outcome: 'unsupported',
            label: null,
            confidence: null,
            reason: 'crop_not_supported',
          }),
          { status: 200 },
        ),
      );

      const res = await new HttpAiProviderAdapter(baseOpts).assess(input);
      expect(res).toEqual({
        provider: 'hf-plant-disease',
        providerRevision: '2026-12-01',
        outcome: 'unsupported',
        label: null,
        confidence: null,
        reason: 'crop_not_supported',
      });
    });

    it('maps HTTP errors to failed without leaking vendor body', async () => {
      global.fetch = jest
        .fn()
        .mockResolvedValue(
          new Response('secret vendor error', { status: 502 }),
        );

      const res = await new HttpAiProviderAdapter(baseOpts).assess(input);
      expect(res).toEqual({
        provider: 'hf-plant-disease',
        providerRevision: '2026-12-01',
        outcome: 'failed',
        label: null,
        confidence: null,
        reason: 'provider_http_error',
      });
    });

    it('maps timeout errors to failed with provider_timeout', async () => {
      const timeoutErr = new DOMException('Timed out', 'TimeoutError');
      global.fetch = jest.fn().mockRejectedValue(timeoutErr);

      const res = await new HttpAiProviderAdapter(baseOpts).assess(input);
      expect(res).toEqual({
        provider: 'hf-plant-disease',
        providerRevision: '2026-12-01',
        outcome: 'failed',
        label: null,
        confidence: null,
        reason: 'provider_timeout',
      });
    });

    it('maps malformed responses to failed with invalid_provider_response', async () => {
      global.fetch = jest
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ unexpected: true }), { status: 200 }),
        );

      const res = await new HttpAiProviderAdapter(baseOpts).assess(input);
      expect(res).toEqual({
        provider: 'hf-plant-disease',
        providerRevision: '2026-12-01',
        outcome: 'failed',
        label: null,
        confidence: null,
        reason: 'invalid_provider_response',
      });
    });
  });
});
