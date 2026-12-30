import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import type { App } from 'supertest/types';
import { randomUUID } from 'node:crypto';
import { Client, type Pool } from 'pg';
import { configureApp, PG_POOL } from '@app/common';
import { ExpertReviewModule } from '../src/expert-review.module';
import {
  CROP_CASE_ADAPTER,
  type CropCaseAdapter,
} from '../src/worker/adapters/crop-case.adapter';
import {
  IDENTITY_ADAPTER,
  type IdentityAdapter,
} from '../src/worker/adapters/identity.adapter';
import {
  CROP_DELIVERY_ADAPTER,
  type CropDeliveryAdapter,
} from '../src/worker/adapters/crop-delivery.adapter';
import {
  NOTIFICATION_DELIVERY_ADAPTER,
  type NotificationDeliveryAdapter,
} from '../src/worker/adapters/notification-delivery.adapter';

describe('expert-review referrals (real PostgreSQL)', () => {
  let app: INestApplication<App>;
  let pool: Pool;
  let workerToken: string;
  let farmerToken: string;
  let cropToken: string;
  const caseIds: string[] = [];
  const cropDeliveries: string[] = [];
  const notificationDeliveries: string[] = [];

  const workerId = '00000000-0000-4000-8000-000000000003';
  const farmerId = '00000000-0000-4000-8000-000000000001';
  const woredaA = '00000000-0000-4000-8000-000000000011';
  const woredaB = '00000000-0000-4000-8000-000000000012';

  beforeAll(async () => {
    const identity: IdentityAdapter = {
      getUser: (userId: string) =>
        Promise.resolve({
          id: userId,
          role: userId === workerId ? 'extension_worker' : 'farmer',
          woredaIds: [woredaA],
        }),
    };
    const crop: CropCaseAdapter = {
      getCase: (caseId: string) =>
        Promise.resolve({
          id: caseId,
          cropName: 'Maize',
          symptoms: 'Leaf spots',
          status: 'referred',
          photoId: null,
          referralPending: false,
          assessment: null,
          workerReply: null,
          createdAt: '2026-12-13T08:00:00.000Z',
          referredAt: '2026-12-13T09:00:00.000Z',
        }),
      getPhoto: () => Promise.resolve(),
    };

    // Replying delivers the WorkerReplied outbox row inline, so the two
    // delivery adapters must be faked like identity/crop above. Left real,
    // each reply POST awaited an HTTP fetch to a service that is not
    // running here (5s AbortSignal.timeout per attempt in
    // postWorkerReplied), which pushed reply tests past Jest's 5s default
    // timeout. Recording fakes keep the delivery assertions below real.
    const cropDelivery: CropDeliveryAdapter = {
      deliver: (event) => {
        cropDeliveries.push(event.replyId);
        return Promise.resolve();
      },
    };
    const notificationDelivery: NotificationDeliveryAdapter = {
      deliver: (event) => {
        notificationDeliveries.push(event.replyId);
        return Promise.resolve();
      },
    };

    const moduleRef = await Test.createTestingModule({
      imports: [ExpertReviewModule],
    })
      .overrideProvider(IDENTITY_ADAPTER)
      .useValue(identity)
      .overrideProvider(CROP_CASE_ADAPTER)
      .useValue(crop)
      .overrideProvider(CROP_DELIVERY_ADAPTER)
      .useValue(cropDelivery)
      .overrideProvider(NOTIFICATION_DELIVERY_ADAPTER)
      .useValue(notificationDelivery)
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    pool = app.get<Pool>(PG_POOL);

    const config = app.get(ConfigService);
    const jwt = new JwtService({});
    const signOpts = {
      privateKey: config.getOrThrow<string>('JWT_PRIVATE_KEY'),
      algorithm: 'RS256' as const,
      issuer: config.get<string>('JWT_ISSUER', 'adip-auth'),
      audience: config.get<string>('JWT_AUDIENCE', 'adip-api'),
      expiresIn: '1h' as const,
    };
    workerToken = await jwt.signAsync(
      { sub: workerId, role: 'extension_worker' },
      signOpts,
    );
    farmerToken = await jwt.signAsync(
      { sub: farmerId, role: 'farmer' },
      signOpts,
    );
    cropToken = tokenFor(
      'crop-reporting',
      config.get<string>('INTERNAL_SERVICE_CREDENTIALS', ''),
    );
  });

  afterAll(async () => {
    const admin = new Client({
      connectionString: process.env.MIGRATION_DATABASE_URL,
    });
    await admin.connect();
    try {
      for (const caseId of caseIds) {
        await admin.query(
          `DELETE FROM expert_review.outbox WHERE case_id = $1`,
          [caseId],
        );
        await admin.query(
          `DELETE FROM expert_review.replies WHERE case_id = $1`,
          [caseId],
        );
        await admin.query(
          `DELETE FROM expert_review.referrals WHERE case_id = $1`,
          [caseId],
        );
      }
      await admin.query(
        `DELETE FROM expert_review.mutation_keys WHERE actor_id = $1`,
        [workerId],
      );
    } finally {
      await admin.end();
    }
    await app.close();
  });

  it('returns the same referral when crop reporting sends the same case twice', async () => {
    const caseId = randomUUID();
    caseIds.push(caseId);
    const body = {
      caseId,
      farmerId,
      woredaId: woredaA,
      reason: 'farmer_requested',
    };
    const first = await request(app.getHttpServer())
      .post('/v1/internal/referrals')
      .set('x-service-token', cropToken)
      .send(body)
      .expect(200);
    const replay = await request(app.getHttpServer())
      .post('/v1/internal/referrals')
      .set('x-service-token', cropToken)
      .send(body)
      .expect(200);
    expect(replay.body).toEqual({ id: readId(first.body), caseId });

    const count = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM expert_review.referrals WHERE case_id = $1`,
      [caseId],
    );
    expect(count.rows[0]?.n).toBe(1);
  });

  it('rejects a queue call with no token or the wrong role', async () => {
    await request(app.getHttpServer()).get('/v1/worker/referrals').expect(401);
    await request(app.getHttpServer())
      .get('/v1/worker/referrals')
      .set('Authorization', `Bearer ${farmerToken}`)
      .expect(403);
  });

  it('hides a referral from a worker who is not assigned to its woreda', async () => {
    const caseId = randomUUID();
    caseIds.push(caseId);
    const created = await request(app.getHttpServer())
      .post('/v1/internal/referrals')
      .set('x-service-token', cropToken)
      .send({
        caseId,
        farmerId,
        woredaId: woredaB,
        reason: 'farmer_requested',
      })
      .expect(200);

    await request(app.getHttpServer())
      .get(`/v1/worker/referrals/${readId(created.body)}`)
      .set('Authorization', `Bearer ${workerToken}`)
      .expect(404);
  });

  it('stores one reply and rejects a different body or a second reply', async () => {
    const caseId = randomUUID();
    caseIds.push(caseId);
    const created = await request(app.getHttpServer())
      .post('/v1/internal/referrals')
      .set('x-service-token', cropToken)
      .send({
        caseId,
        farmerId,
        woredaId: woredaA,
        reason: 'farmer_requested',
      })
      .expect(200);
    const referralId = readId(created.body);
    const detail = await request(app.getHttpServer())
      .get(`/v1/worker/referrals/${referralId}`)
      .set('Authorization', `Bearer ${workerToken}`)
      .expect(200);
    expect(detail.body).toMatchObject({ reason: 'farmer_requested' });

    const list = await request(app.getHttpServer())
      .get('/v1/worker/referrals')
      .set('Authorization', `Bearer ${workerToken}`)
      .expect(200);
    const listed = (
      list.body as { items: Array<{ id: string; reason: string }> }
    ).items.find((item) => item.id === referralId);
    expect(listed).toMatchObject({ reason: 'farmer_requested' });
    const replyBody = { action: 'advise', message: 'Check the lower leaves.' };

    const first = await request(app.getHttpServer())
      .post(`/v1/worker/referrals/${referralId}/reply`)
      .set('Authorization', `Bearer ${workerToken}`)
      .set('Idempotency-Key', 'reply-key-1')
      .send(replyBody)
      .expect(200);
    expect(first.body).toMatchObject({
      action: 'advise',
      message: 'Check the lower leaves.',
      caseId,
    });

    const replay = await request(app.getHttpServer())
      .post(`/v1/worker/referrals/${referralId}/reply`)
      .set('Authorization', `Bearer ${workerToken}`)
      .set('Idempotency-Key', 'reply-key-1')
      .send(replyBody)
      .expect(200);
    expect(readId(replay.body)).toBe(readId(first.body));

    await request(app.getHttpServer())
      .post(`/v1/worker/referrals/${referralId}/reply`)
      .set('Authorization', `Bearer ${workerToken}`)
      .set('Idempotency-Key', 'reply-key-1')
      .send({ action: 'advise', message: 'A different message.' })
      .expect(409);

    await request(app.getHttpServer())
      .post(`/v1/worker/referrals/${referralId}/reply`)
      .set('Authorization', `Bearer ${workerToken}`)
      .set('Idempotency-Key', 'reply-key-2')
      .send({ action: 'request_clearer_photo', message: 'Please retake it.' })
      .expect(409);

    const replies = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM expert_review.replies WHERE case_id = $1`,
      [caseId],
    );
    const outbox = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM expert_review.outbox WHERE case_id = $1`,
      [caseId],
    );
    expect(replies.rows[0]?.n).toBe(1);
    expect(outbox.rows[0]?.n).toBe(1);
    // The stored reply was delivered once to each destination, inline.
    const replyId = readId(first.body);
    expect(cropDeliveries.filter((id) => id === replyId)).toHaveLength(1);
    expect(notificationDeliveries.filter((id) => id === replyId)).toHaveLength(
      1,
    );
  });

  it('returns a stored reply to crop reporting through the internal lookup', async () => {
    const caseId = randomUUID();
    caseIds.push(caseId);
    const created = await request(app.getHttpServer())
      .post('/v1/internal/referrals')
      .set('x-service-token', cropToken)
      .send({
        caseId,
        farmerId,
        woredaId: woredaA,
        reason: 'farmer_requested',
      })
      .expect(200);
    const reply = await request(app.getHttpServer())
      .post(`/v1/worker/referrals/${readId(created.body)}/reply`)
      .set('Authorization', `Bearer ${workerToken}`)
      .set('Idempotency-Key', 'reply-lookup-1')
      .send({ action: 'advise', message: 'Water the rows in the morning.' })
      .expect(200);
    const replyId = readId(reply.body);

    const found = await request(app.getHttpServer())
      .get(`/v1/internal/replies/${replyId}`)
      .set('x-service-token', cropToken)
      .expect(200);
    expect(found.body).toEqual({
      id: replyId,
      action: 'advise',
      message: 'Water the rows in the morning.',
      createdAt: readCreatedAt(reply.body),
      caseId,
      correctionVerdict: null,
      correctedLabel: null,
    });
  });

  it('passes an AI correction to crop reporting but keeps the note internal (CR-009)', async () => {
    const caseId = randomUUID();
    caseIds.push(caseId);
    const created = await request(app.getHttpServer())
      .post('/v1/internal/referrals')
      .set('x-service-token', cropToken)
      .send({
        caseId,
        farmerId,
        woredaId: woredaA,
        reason: 'farmer_requested',
      })
      .expect(200);
    const reply = await request(app.getHttpServer())
      .post(`/v1/worker/referrals/${readId(created.body)}/reply`)
      .set('Authorization', `Bearer ${workerToken}`)
      .set('Idempotency-Key', 'reply-correction-1')
      .send({
        action: 'advise',
        message: 'This is rust, not blight. Remove the worst leaves.',
        correctionVerdict: 'incorrect',
        correctedLabel: 'Wheat stem rust',
        correctionNote: 'Pustules are orange-brown.',
      })
      .expect(200);

    const found = await request(app.getHttpServer())
      .get(`/v1/internal/replies/${readId(reply.body)}`)
      .set('x-service-token', cropToken)
      .expect(200);
    expect(found.body).toMatchObject({
      correctionVerdict: 'incorrect',
      correctedLabel: 'Wheat stem rust',
    });
    expect(found.body).not.toHaveProperty('correctionNote');
  });

  it('hides an unknown reply from the internal lookup', async () => {
    await request(app.getHttpServer())
      .get('/v1/internal/replies/00000000-0000-4000-8000-000000000099')
      .set('x-service-token', cropToken)
      .expect(404);
  });

  it('rejects an internal reply lookup with no token or the wrong caller', async () => {
    const replyId = '00000000-0000-4000-8000-000000000099';
    await request(app.getHttpServer())
      .get(`/v1/internal/replies/${replyId}`)
      .expect(401);

    const config = app.get(ConfigService);
    const reviewToken = tokenFor(
      'expert-review',
      config.get<string>('INTERNAL_SERVICE_CREDENTIALS', ''),
    );
    await request(app.getHttpServer())
      .get(`/v1/internal/replies/${replyId}`)
      .set('x-service-token', reviewToken)
      .expect(403);
  });

  it('rejects an internal reply lookup with an invalid reply id', async () => {
    await request(app.getHttpServer())
      .get('/v1/internal/replies/not-a-uuid')
      .set('x-service-token', cropToken)
      .expect(400);
  });

  it('rejects a reply body that misses the contract fields', async () => {
    const caseId = randomUUID();
    caseIds.push(caseId);
    const created = await request(app.getHttpServer())
      .post('/v1/internal/referrals')
      .set('x-service-token', cropToken)
      .send({
        caseId,
        farmerId,
        woredaId: woredaA,
        reason: 'farmer_requested',
      })
      .expect(200);

    const res = await request(app.getHttpServer())
      .post(`/v1/worker/referrals/${readId(created.body)}/reply`)
      .set('Authorization', `Bearer ${workerToken}`)
      .set('Idempotency-Key', 'reply-key-bad')
      .send({ action: 'confirm' })
      .expect(400);
    expect(hasFieldErrors(res.body)).toBe(true);
  });
});

function readId(body: unknown): string {
  if (!body || typeof body !== 'object' || !('id' in body)) {
    throw new Error('response is missing id');
  }
  const id = body.id;
  if (typeof id !== 'string') throw new Error('response id is not a string');
  return id;
}

function readCreatedAt(body: unknown): string {
  if (!body || typeof body !== 'object' || !('createdAt' in body)) {
    throw new Error('response is missing createdAt');
  }
  const createdAt = body.createdAt;
  if (typeof createdAt !== 'string') {
    throw new Error('response createdAt is not a string');
  }
  return createdAt;
}

function hasFieldErrors(body: unknown): boolean {
  return Boolean(body && typeof body === 'object' && 'fieldErrors' in body);
}

function tokenFor(caller: string, raw: string): string {
  for (const pair of raw.split(',')) {
    const idx = pair.indexOf(':');
    if (idx > 0 && pair.slice(0, idx).trim() === caller) {
      return pair.slice(idx + 1).trim();
    }
  }
  return '';
}
