import { CROP_TOKEN, REVIEW_TOKEN } from './test-env';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import {
  DependencyUnavailableError,
  NotFoundError,
  PG_POOL,
  configureApp,
} from '@app/common';
import { AiAssessmentModule } from '../src/ai-assessment.module';
import {
  AI_PROVIDER_ADAPTER,
  type AiProviderAdapter,
} from '../src/assessments/adapters/ai-provider.adapter';
import {
  CROP_PHOTO_CLIENT,
  type CropPhotoClient,
} from '../src/assessments/adapters/crop-photo.adapter';
import { AssessmentsRepository } from '../src/assessments/assessments.repository';
import type {
  AssessmentRecord,
  NewAssessmentRecord,
} from '../src/assessments/domain/assessment.types';

const ATTEMPT_1 = '00000000-0000-4000-8000-000000000301';
const CASE_A = '00000000-0000-4000-8000-000000000021';
const PHOTO_A = '00000000-0000-4000-8000-000000000201';
const CROP_MAIZE = '00000000-0000-4000-8000-000000000101';
const CROP_TOMATO = '00000000-0000-4000-8000-000000000102';

interface ErrorBody {
  statusCode: number;
  code: string;
  message: string;
  fieldErrors?: Record<string, string[]>;
}
const errorBody = (res: request.Response) => res.body as ErrorBody;

describe('ai-assessment POST /v1/internal/assessments (e2e)', () => {
  let app: INestApplication<App>;
  let http: ReturnType<typeof request>;
  let store: Map<string, AssessmentRecord>;
  let getPhoto: jest.Mock;
  let assess: jest.Mock;

  beforeAll(async () => {
    store = new Map();
    const repoMock = {
      findByAttemptId: jest.fn((attemptId: string) =>
        Promise.resolve(store.get(attemptId) ?? null),
      ),
      insertOrGetExisting: jest.fn((rec: NewAssessmentRecord) => {
        const existing = store.get(rec.attemptId);
        if (existing) return Promise.resolve(existing);
        const saved: AssessmentRecord = { ...rec, createdAt: new Date() };
        store.set(rec.attemptId, saved);
        return Promise.resolve(saved);
      }),
    };

    getPhoto = jest.fn();
    assess = jest.fn();
    const photoMock: CropPhotoClient = { getPhoto };
    const providerMock: AiProviderAdapter = { assess };

    const moduleRef = await Test.createTestingModule({
      imports: [AiAssessmentModule],
    })
      .overrideProvider(PG_POOL)
      .useValue({
        query: jest.fn().mockResolvedValue({ rows: [] }),
        end: jest.fn(),
      })
      .overrideProvider(AssessmentsRepository)
      .useValue(repoMock)
      .overrideProvider(CROP_PHOTO_CLIENT)
      .useValue(photoMock)
      .overrideProvider(AI_PROVIDER_ADAPTER)
      .useValue(providerMock)
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
  });

  beforeEach(() => {
    store.clear();
    getPhoto.mockReset().mockResolvedValue({
      buffer: Buffer.from([0xff, 0xd8, 0xff]),
      mime: 'image/jpeg',
    });
    assess.mockReset().mockResolvedValue({
      provider: 'fake-deterministic',
      providerRevision: '0.1.0',
      outcome: 'successful',
      label: 'Maize common rust',
      confidence: 0.85,
      reason: null,
    });
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  const validBody = {
    attemptId: ATTEMPT_1,
    caseId: CASE_A,
    photoId: PHOTO_A,
    cropId: CROP_MAIZE,
  };

  it('rejects missing X-Service-Token with 401', async () => {
    const res = await http
      .post('/v1/internal/assessments')
      .send(validBody)
      .expect(401);
    expect(errorBody(res).code).toBe('UNAUTHENTICATED');
  });

  it('rejects wrong caller (expert-review) with 403', async () => {
    const res = await http
      .post('/v1/internal/assessments')
      .set('x-service-token', REVIEW_TOKEN)
      .send(validBody)
      .expect(403);
    expect(errorBody(res).code).toBe('FORBIDDEN');
  });

  it('rejects invalid body and unknown properties with 400 + fieldErrors', async () => {
    const res = await http
      .post('/v1/internal/assessments')
      .set('x-service-token', CROP_TOKEN)
      .send({ attemptId: 'not-a-uuid', extra: true })
      .expect(400);
    expect(errorBody(res).code).toBe('VALIDATION_ERROR');
    expect(errorBody(res).fieldErrors).toBeDefined();
    expect(errorBody(res).fieldErrors?.attemptId).toBeDefined();
  });

  it('assesses, persists, replays idempotently, and rejects conflicting replay with 409', async () => {
    const first = await http
      .post('/v1/internal/assessments')
      .set('x-service-token', CROP_TOKEN)
      .send(validBody)
      .expect(200);

    expect(first.body).toEqual({
      outcome: 'successful',
      label: 'Maize common rust',
      confidence: 0.85,
      reason: null,
    });

    const replay = await http
      .post('/v1/internal/assessments')
      .set('x-service-token', CROP_TOKEN)
      .send(validBody)
      .expect(200);

    expect(replay.body).toEqual(first.body);
    expect(assess).toHaveBeenCalledTimes(1);

    await http
      .post('/v1/internal/assessments')
      .set('x-service-token', CROP_TOKEN)
      .send({ ...validBody, cropId: CROP_TOMATO })
      .expect(409);
  });

  it('returns 404 when crop-reporting denies or lacks the photo', async () => {
    getPhoto.mockRejectedValue(new NotFoundError());
    await http
      .post('/v1/internal/assessments')
      .set('x-service-token', CROP_TOKEN)
      .send(validBody)
      .expect(404);
  });

  it('returns 503 when crop-reporting is unavailable', async () => {
    getPhoto.mockRejectedValue(new DependencyUnavailableError());
    await http
      .post('/v1/internal/assessments')
      .set('x-service-token', CROP_TOKEN)
      .send(validBody)
      .expect(503);
  });
});
