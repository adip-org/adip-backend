import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApp } from '@app/common';
import { Pool } from 'pg';
import { AuthModule } from '../../auth/src/auth.module';
import { CropReportingModule } from '../src/crop-reporting.module';

/**
 * Full real-DB, real-HTTP integration test across auth + crop-reporting:
 * - Walks region › zone › woreda via GET /v1/auth/areas
 * - Registers a farmer in a woreda outside the first 100 alphabetical rows (e.g. Dugda)
 * - Fetches GET /v1/admin-areas/assigned (real HttpIdentityClient -> Auth service)
 * - Verifies POST /v1/cases succeeds for registered woreda (201)
 * - Verifies POST /v1/cases rejects another woreda with 403 Forbidden
 */
describe('registration to crop report submission (e2e, real auth + crop-reporting)', () => {
  let authApp: INestApplication<Server>;
  let cropApp: INestApplication<App>;
  let adminPool: Pool;
  let originalAuthUrl: string | undefined;
  let originalSignupLimit: string | undefined;

  const createdPhones: string[] = [];
  const createdCaseIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    originalAuthUrl = process.env.AUTH_URL;
    originalSignupLimit = process.env.AUTH_SIGNUP_RATE_LIMIT;
    process.env.AUTH_SIGNUP_RATE_LIMIT = '100';

    const authModule = await Test.createTestingModule({
      imports: [AuthModule],
    }).compile();
    authApp = configureApp(
      authModule.createNestApplication(),
    ) as INestApplication<Server>;
    await authApp.listen(0, '127.0.0.1');
    const authAddr = authApp.getHttpServer().address() as AddressInfo;
    process.env.AUTH_URL = `http://127.0.0.1:${authAddr.port}/v1`;

    const cropModule = await Test.createTestingModule({
      imports: [CropReportingModule],
    }).compile();
    cropModule.get(ConfigService).set('AUTH_URL', process.env.AUTH_URL);
    cropApp = configureApp(
      cropModule.createNestApplication(),
    ) as INestApplication<App>;
    await cropApp.init();

    adminPool = new Pool({
      connectionString: process.env.MIGRATION_DATABASE_URL,
    });
  });

  afterAll(async () => {
    if (originalAuthUrl === undefined) {
      delete process.env.AUTH_URL;
    } else {
      process.env.AUTH_URL = originalAuthUrl;
    }
    if (originalSignupLimit === undefined) {
      delete process.env.AUTH_SIGNUP_RATE_LIMIT;
    } else {
      process.env.AUTH_SIGNUP_RATE_LIMIT = originalSignupLimit;
    }

    for (const id of createdCaseIds) {
      await adminPool.query(
        'DELETE FROM crop_reporting.jobs WHERE case_id = $1',
        [id],
      );
      await adminPool.query(
        'DELETE FROM crop_reporting.photos WHERE case_id = $1',
        [id],
      );
      await adminPool.query('DELETE FROM crop_reporting.cases WHERE id = $1', [
        id,
      ]);
    }
    if (createdUserIds.length > 0) {
      await adminPool.query(
        'DELETE FROM crop_reporting.mutation_keys WHERE actor_id = ANY($1::uuid[])',
        [createdUserIds],
      );
    }
    if (createdPhones.length > 0) {
      await adminPool.query(
        'DELETE FROM auth.users WHERE phone_normalized = ANY($1)',
        [createdPhones],
      );
    }
    await adminPool.end();
    await cropApp.close();
    await authApp.close();
  });

  it('registers a farmer with region/zone/woreda, retrieves assigned hierarchy, allows authorized submit, and rejects unauthorized woreda', async () => {
    // 1. Walk region -> zone -> woreda via auth public picker
    const regionsRes = await request(authApp.getHttpServer())
      .get('/v1/auth/areas')
      .expect(200);
    const regions = (
      regionsRes.body as {
        items: Array<{
          id: string;
          name: string;
        }>;
      }
    ).items;
    const oromia = regions.find((r) => r.name === 'Oromia');
    expect(oromia).toBeDefined();

    const zonesRes = await request(authApp.getHttpServer())
      .get('/v1/auth/areas')
      .query({ parentId: oromia!.id })
      .expect(200);
    const zones = (
      zonesRes.body as { items: Array<{ id: string; name: string }> }
    ).items;
    const eastShewa = zones.find((z) => z.name === 'East Shewa');
    expect(eastShewa).toBeDefined();

    const woredasRes = await request(authApp.getHttpServer())
      .get('/v1/auth/areas')
      .query({ parentId: eastShewa!.id })
      .expect(200);
    const woredas = (
      woredasRes.body as {
        items: Array<{
          id: string;
          name: string;
        }>;
      }
    ).items;
    const dugda = woredas.find((w) => w.name === 'Dugda');
    const adaa = woredas.find((w) => w.name === "Ada'a");
    expect(dugda).toBeDefined();
    expect(adaa).toBeDefined();

    // 2. Register a new farmer assigned to Dugda (not in top-100 alphabetical page!)
    const localPhone = `091${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
    createdPhones.push(`+251${localPhone.slice(1)}`);

    const signUpRes = await request(authApp.getHttpServer())
      .post('/v1/auth/register/farmer')
      .send({
        fullName: 'E2E Registered Farmer',
        phone: localPhone,
        woredaId: dugda!.id,
        password: 'farmer-pass-1234',
      })
      .expect(201);

    const signUpBody = signUpRes.body as {
      accessToken: string;
      user: { id: string; woredaIds: string[] };
    };
    const token = signUpBody.accessToken;
    const userId = signUpBody.user.id;
    createdUserIds.push(userId);
    expect(signUpBody.user.woredaIds).toEqual([dugda!.id]);

    // 3. Query assigned location hierarchy from crop-reporting (calls real auth internal API)
    const assignedRes = await request(cropApp.getHttpServer())
      .get('/v1/admin-areas/assigned')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect((assignedRes.body as { items: unknown[] }).items).toEqual([
      {
        regionId: oromia!.id,
        regionName: 'Oromia',
        zoneId: eastShewa!.id,
        zoneName: 'East Shewa',
        woredaId: dugda!.id,
        woredaName: 'Dugda',
      },
    ]);

    // 4. Pick a valid crop
    const cropsRes = await request(cropApp.getHttpServer())
      .get('/v1/crops')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const cropId = (cropsRes.body as { items: Array<{ id: string }> }).items[0]
      .id;

    // 5. Attempting to submit with a different woreda (Ada'a) must be rejected with 403
    const forbiddenRes = await request(cropApp.getHttpServer())
      .post('/v1/cases')
      .set('Authorization', `Bearer ${token}`)
      .send({
        cropId,
        woredaId: adaa!.id,
        symptoms: 'Attempted cross-woreda report',
      })
      .expect(403);
    const forbiddenBody = forbiddenRes.body as {
      code: string;
      message: string;
    };
    expect(forbiddenBody.code).toBe('FORBIDDEN');
    expect(forbiddenBody.message).toBe(
      'Woreda is not permitted for this account.',
    );

    // 6. Submitting with the farmer's registered woreda (Dugda) succeeds with 201
    const createdRes = await request(cropApp.getHttpServer())
      .post('/v1/cases')
      .set('Authorization', `Bearer ${token}`)
      .send({
        cropId,
        woredaId: dugda!.id,
        symptoms: 'Yellowing leaves',
      })
      .expect(201);
    const createdBody = createdRes.body as {
      id: string;
      woredaName: string;
      status: string;
    };
    createdCaseIds.push(createdBody.id);
    expect(createdBody.woredaName).toBe('Dugda');
    expect(createdBody.status).toBe('submitted');
  });
});
