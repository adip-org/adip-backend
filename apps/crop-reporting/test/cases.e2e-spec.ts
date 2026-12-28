import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import type { App } from 'supertest/types';
import { randomUUID } from 'node:crypto';
import { configureApp, PG_POOL } from '@app/common';
import { Client, type Pool } from 'pg';
import { CropReportingModule } from '../src/crop-reporting.module';
import {
  IDENTITY_CLIENT,
  REVIEW_CLIENT,
  type IdentityClient,
  type ReviewClient,
} from '../src/cases/crop.service';
import { PHOTO_STORAGE, type PhotoStorage } from '../src/cases/photo-storage';

const VALID_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('crop-reporting cases e2e (real PostgreSQL)', () => {
  let app: INestApplication<App>;
  let pool: Pool;
  let farmerAToken: string;
  let farmerBToken: string;
  let workerToken: string;
  let cropId: string;
  let woredaAId: string;
  const createdCaseIds: string[] = [];

  const farmerAId = '00000000-0000-4000-8000-000000000001';
  const farmerBId = '00000000-0000-4000-8000-000000000002';
  const workerId = '00000000-0000-4000-8000-000000000003';

  beforeAll(async () => {
    // In-memory stand-in for Cloudinary: no live vendor calls in tests.
    const storedPhotos = new Map<string, Buffer>();
    const fakePhotoStorage: PhotoStorage = {
      upload: (publicId, buffer) => {
        const secureUrl = `https://res.cloudinary.com/test/image/upload/${publicId}.jpg`;
        storedPhotos.set(secureUrl, buffer);
        return Promise.resolve({
          publicId,
          secureUrl,
          mime: 'image/jpeg' as const,
          bytes: buffer.length,
          width: 1,
          height: 1,
        });
      },
      delete: (publicId) => {
        storedPhotos.delete(
          `https://res.cloudinary.com/test/image/upload/${publicId}.jpg`,
        );
        return Promise.resolve();
      },
      download: (secureUrl) => {
        const buffer = storedPhotos.get(secureUrl);
        return buffer
          ? Promise.resolve(buffer)
          : Promise.reject(new Error('not found'));
      },
    };

    const stubIdentity: IdentityClient = {
      getUser: (userId: string) =>
        Promise.resolve({
          id: userId,
          role: userId === workerId ? 'extension_worker' : 'farmer',
          woredaIds: [woredaAId],
        }),
    };

    const reviewDown: ReviewClient = {
      createReferral: () => Promise.reject(new Error('expert-review down')),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [CropReportingModule],
    })
      .overrideProvider(IDENTITY_CLIENT)
      .useValue(stubIdentity)
      .overrideProvider(REVIEW_CLIENT)
      .useValue(reviewDown)
      .overrideProvider(PHOTO_STORAGE)
      .useValue(fakePhotoStorage)
      .compile();

    app = configureApp(
      moduleRef.createNestApplication(),
    ) as INestApplication<App>;
    await app.init();

    pool = app.get<Pool>(PG_POOL);
    const cropRes = await pool.query<{ id: string }>(
      'SELECT id FROM crop_reporting.crops LIMIT 1',
    );
    const areaRes = await pool.query<{ id: string }>(
      "SELECT id FROM auth.admin_areas WHERE level = 'woreda' LIMIT 1",
    );
    cropId = cropRes.rows[0].id;
    woredaAId = areaRes.rows[0].id;

    const config = app.get(ConfigService);
    const jwt = new JwtService({});
    const signOpts = {
      privateKey: config.getOrThrow<string>('JWT_PRIVATE_KEY'),
      algorithm: 'RS256' as const,
      issuer: config.get<string>('JWT_ISSUER', 'adip-auth'),
      audience: config.get<string>('JWT_AUDIENCE', 'adip-api'),
      expiresIn: '1h',
    };
    farmerAToken = await jwt.signAsync(
      { sub: farmerAId, role: 'farmer' },
      signOpts,
    );
    farmerBToken = await jwt.signAsync(
      { sub: farmerBId, role: 'farmer' },
      signOpts,
    );
    workerToken = await jwt.signAsync(
      { sub: workerId, role: 'extension_worker' },
      signOpts,
    );
  });

  afterAll(async () => {
    const cleanup = new Client({
      connectionString: process.env.MIGRATION_DATABASE_URL,
    });
    await cleanup.connect();
    try {
      for (const id of createdCaseIds) {
        await cleanup.query(
          'DELETE FROM crop_reporting.jobs WHERE case_id = $1',
          [id],
        );
        await cleanup.query(
          'DELETE FROM crop_reporting.photos WHERE case_id = $1',
          [id],
        );
        await cleanup.query('DELETE FROM crop_reporting.cases WHERE id = $1', [
          id,
        ]);
      }
      await cleanup.query(
        'DELETE FROM crop_reporting.mutation_keys WHERE actor_id IN ($1, $2)',
        [farmerAId, farmerBId],
      );
    } finally {
      await cleanup.end();
    }
    await pool.query(
      'DELETE FROM crop_reporting.mutation_keys WHERE actor_id IN ($1, $2)',
      [farmerAId, farmerBId],
    );
    await app.close();
  });

  it('rejects unauthenticated requests and wrong roles', async () => {
    await request(app.getHttpServer()).get('/v1/crops').expect(401);
    await request(app.getHttpServer())
      .post('/v1/cases')
      .set('Authorization', `Bearer ${workerToken}`)
      .send({ cropId, woredaId: woredaAId })
      .expect(403);
  });

  it('executes full POST create, PATCH/PUT update, photo upload, retrieval, isolation, and refer', async () => {
    // 1. Lookup endpoints
    const cropsRes = await request(app.getHttpServer())
      .get('/v1/crops')
      .set('Authorization', `Bearer ${farmerAToken}`)
      .expect(200);
    const cropsBody = cropsRes.body as { items: unknown[] };
    expect(cropsBody.items.length).toBeGreaterThan(0);

    const areasRes = await request(app.getHttpServer())
      .get('/v1/admin-areas')
      .set('Authorization', `Bearer ${farmerAToken}`)
      .expect(200);
    const areasBody = areasRes.body as { items: unknown[] };
    expect(areasBody.items.length).toBeGreaterThan(0);

    // 2. Invalid input -> 400
    await request(app.getHttpServer())
      .post('/v1/cases')
      .set('Authorization', `Bearer ${farmerAToken}`)
      .send({ cropId: 'not-a-uuid', woredaId: woredaAId })
      .expect(400);

    // 3. POST /v1/cases with optional description & idempotency key -> 201
    const createKey = randomUUID();
    const createRes = await request(app.getHttpServer())
      .post('/v1/cases')
      .set('Authorization', `Bearer ${farmerAToken}`)
      .set('Idempotency-Key', createKey)
      .send({ cropId, woredaId: woredaAId })
      .expect(201);
    const createBody = createRes.body as {
      id: string;
      status: string;
      symptoms: string;
    };
    const caseId = createBody.id;
    createdCaseIds.push(caseId);
    expect(createBody.status).toBe('submitted');
    expect(createBody.symptoms).toBe('');

    // Duplicate POST with same Idempotency-Key returns same case
    const replayRes = await request(app.getHttpServer())
      .post('/v1/cases')
      .set('Authorization', `Bearer ${farmerAToken}`)
      .set('Idempotency-Key', createKey)
      .send({ cropId, woredaId: woredaAId })
      .expect(201);
    expect((replayRes.body as { id: string }).id).toBe(caseId);

    // Reused Idempotency-Key with different payload -> 409
    await request(app.getHttpServer())
      .post('/v1/cases')
      .set('Authorization', `Bearer ${farmerAToken}`)
      .set('Idempotency-Key', createKey)
      .send({ cropId, woredaId: woredaAId, symptoms: 'Different' })
      .expect(409);

    // 4. PATCH /v1/cases/:caseId updates existing case
    const patchRes = await request(app.getHttpServer())
      .patch(`/v1/cases/${caseId}`)
      .set('Authorization', `Bearer ${farmerAToken}`)
      .send({ symptoms: 'Updated leaf spots' })
      .expect(200);
    expect((patchRes.body as { symptoms: string }).symptoms).toBe(
      'Updated leaf spots',
    );

    // 5. Invalid media -> 415; valid PNG -> 200
    await request(app.getHttpServer())
      .post(`/v1/cases/${caseId}/photos`)
      .set('Authorization', `Bearer ${farmerAToken}`)
      .set('Idempotency-Key', randomUUID())
      .attach('photo', Buffer.from('not-an-image'), 'bad.txt')
      .expect(415);

    const photoKey = randomUUID();
    const photoRes = await request(app.getHttpServer())
      .post(`/v1/cases/${caseId}/photos`)
      .set('Authorization', `Bearer ${farmerAToken}`)
      .set('Idempotency-Key', photoKey)
      .attach('photo', VALID_PNG, 'leaf.png')
      .expect(200);
    const photoId = (photoRes.body as { photoId: string }).photoId;
    expect(photoId).toBeTruthy();

    // 6. Protected photo retrieval & Farmer B isolation (404)
    await request(app.getHttpServer())
      .get(`/v1/cases/${caseId}/photos/${photoId}`)
      .set('Authorization', `Bearer ${farmerAToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/v1/cases/${caseId}`)
      .set('Authorization', `Bearer ${farmerBToken}`)
      .expect(404);

    // 7. Manual referral
    const referRes = await request(app.getHttpServer())
      .post(`/v1/cases/${caseId}/refer`)
      .set('Authorization', `Bearer ${farmerAToken}`)
      .set('Idempotency-Key', randomUUID())
      .expect(200);
    expect(
      (referRes.body as { referralPending: boolean }).referralPending,
    ).toBe(true);
  });
});
