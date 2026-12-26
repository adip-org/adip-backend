import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApp, parseServiceCredentials } from '@app/common';
import { AiAssessmentModule } from '../src/ai-assessment.module';
import { AI_VISION_PROVIDER } from '../src/assessment/application/ports/ai-vision-provider.port';
import { CROP_PHOTO_PORT } from '../src/assessment/application/ports/crop-photo.port';
import { DeterministicFakeVisionAdapter } from '../src/assessment/infrastructure/adapters/providers/deterministic-fake.adapter';

const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('ai-assessment /v1/internal/assessments (e2e)', () => {
  let app: INestApplication<App>;
  let cropToken: string;
  let expertToken: string;

  const attemptId = '00000000-0000-4000-8000-000000000901';
  const caseId = '00000000-0000-4000-8000-000000000021';
  const photoId = '00000000-0000-4000-8000-000000000051';
  const cropId = '00000000-0000-4000-8000-000000000101';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AiAssessmentModule],
    })
      .overrideProvider(AI_VISION_PROVIDER)
      .useValue(new DeterministicFakeVisionAdapter('test-model'))
      .overrideProvider(CROP_PHOTO_PORT)
      .useValue({
        getAuthorizedPhoto: () =>
          Promise.resolve({
            bytes: new Uint8Array(PNG_BYTES),
            mimeType: 'image/png',
          }),
      })
      .compile();

    app = configureApp(
      moduleRef.createNestApplication(),
    ) as INestApplication<App>;
    await app.init();

    const config = app.get(ConfigService);
    const creds = parseServiceCredentials(
      config.get<string>('INTERNAL_SERVICE_CREDENTIALS'),
    );
    cropToken = creds.get('crop-reporting')?.toString('utf8') ?? '';
    expertToken = creds.get('expert-review')?.toString('utf8') ?? '';
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects unauthenticated callers (401), disallowed callers (403), and invalid bodies (400)', async () => {
    await request(app.getHttpServer())
      .post('/v1/internal/assessments')
      .send({ attemptId, caseId, photoId, cropId })
      .expect(401);

    await request(app.getHttpServer())
      .post('/v1/internal/assessments')
      .set('x-service-token', expertToken)
      .send({ attemptId, caseId, photoId, cropId })
      .expect(403);

    await request(app.getHttpServer())
      .post('/v1/internal/assessments')
      .set('x-service-token', cropToken)
      .send({ attemptId: 'bad-uuid', caseId, photoId, cropId })
      .expect(400);
  });

  it('evaluates crop photo, deduplicates by attemptId, and rejects conflicting attempt reuse', async () => {
    const first = await request(app.getHttpServer())
      .post('/v1/internal/assessments')
      .set('x-service-token', cropToken)
      .send({ attemptId, caseId, photoId, cropId })
      .expect(200);

    expect(first.body).toEqual({
      outcome: 'successful',
      label: 'Leaf blight',
      confidence: 0.84,
      reason: 'Deterministic test prediction.',
    });

    const replay = await request(app.getHttpServer())
      .post('/v1/internal/assessments')
      .set('x-service-token', cropToken)
      .send({ attemptId, caseId, photoId, cropId })
      .expect(200);
    expect(replay.body).toEqual(first.body);

    await request(app.getHttpServer())
      .post('/v1/internal/assessments')
      .set('x-service-token', cropToken)
      .send({
        attemptId,
        caseId: '00000000-0000-4000-8000-000000000022',
        photoId,
        cropId,
      })
      .expect(409);
  });
});
