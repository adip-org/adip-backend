/**
 * Own-profile HTTP tests (F06–F08, E05–E07) against the REAL local database.
 * Needs: `npm run setup:env`, `docker compose up -d postgres`, `npm run db:seed`.
 * Uses fresh test users (random phones), never the seeded demo accounts, and
 * deletes them afterwards.
 */
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApp } from '@app/common';
import { AuthModule } from '../src/auth.module';

const WOREDA_A = '00000000-0000-4000-8000-000000000011';
const WOREDA_B = '00000000-0000-4000-8000-000000000012';
const OROMIA = '267e9320-3530-47db-a701-c29a1ce0e0da';

interface Body {
  code?: string;
  accessToken?: string;
  fieldErrors?: Record<string, string[]>;
  [key: string]: unknown;
}
const body = (res: request.Response) => res.body as Body;

/** Random synthetic number in the +2519 2x range (not a seeded demo number). */
const randomPhone = () =>
  `092${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
const e164 = (phone: string) => `+251${phone.slice(1)}`;

describe('own profile (e2e, real database)', () => {
  let app: INestApplication<App>;
  let http: ReturnType<typeof request>;
  let db: Pool;
  const createdIds: string[] = [];

  const farmerPassword = 'farmer-pass-123';
  const workerPassword = 'worker-pass-123';
  let farmerId: string;
  let farmerPhone: string;
  let farmerToken: string;
  let workerToken: string;
  let workerPhone: string;

  const login = async (phone: string, password: string) =>
    body(
      await http
        .post('/v1/auth/login/password')
        .send({ phone, password })
        .expect(200),
    ).accessToken!;

  beforeAll(async () => {
    process.env.AUTH_SIGNUP_RATE_LIMIT = '100';
    const moduleRef = await Test.createTestingModule({
      imports: [AuthModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
    db = new Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });

    farmerPhone = randomPhone();
    const signUp = await http
      .post('/v1/auth/register/farmer')
      .send({
        fullName: 'Profile Farmer',
        phone: farmerPhone,
        woredaId: WOREDA_A,
        password: farmerPassword,
      })
      .expect(201);
    farmerToken = body(signUp).accessToken!;
    farmerId = (body(signUp).user as { id: string }).id;
    createdIds.push(farmerId);

    // An approved worker with an office-set staff ID (what the office scripts do).
    const workerId = randomUUID();
    workerPhone = randomPhone();
    createdIds.push(workerId);
    await db.query(
      `INSERT INTO auth.users
         (id, full_name, phone_normalized, password_hash, role, status, staff_id)
       VALUES ($1, 'Profile Worker', $2, $3, 'extension_worker', 'active', 'EW-E2E-0001')`,
      [workerId, e164(workerPhone), await bcrypt.hash(workerPassword, 4)],
    );
    await db.query(
      `INSERT INTO auth.worker_assignments (worker_id, area_id) VALUES ($1, $2)`,
      [workerId, WOREDA_A],
    );
    workerToken = await login(workerPhone, workerPassword);
  });

  afterAll(async () => {
    await db.query(
      'DELETE FROM auth.worker_assignments WHERE worker_id = ANY($1)',
      [createdIds],
    );
    await db.query('DELETE FROM auth.users WHERE id = ANY($1)', [createdIds]);
    await db.end();
    await app.close();
  });

  const asFarmer = (req: request.Test) =>
    req.set('Authorization', `Bearer ${farmerToken}`);
  const asWorker = (req: request.Test) =>
    req.set('Authorization', `Bearer ${workerToken}`);

  describe('GET /v1/me/profile', () => {
    it('returns the farmer profile with the woreda name (F06)', async () => {
      const res = await asFarmer(http.get('/v1/me/profile')).expect(200);
      expect(res.body).toEqual({
        id: farmerId,
        role: 'farmer',
        fullName: 'Profile Farmer',
        phone: e164(farmerPhone),
        staffId: null,
        woredas: [
          { id: WOREDA_A, name: "Ada'a", zone: 'East Shewa', region: 'Oromia' },
        ],
      });
    });

    it('returns the worker staff ID and assigned woreda (E05)', async () => {
      const res = await asWorker(http.get('/v1/me/profile')).expect(200);
      expect(res.body).toMatchObject({
        role: 'extension_worker',
        fullName: 'Profile Worker',
        staffId: 'EW-E2E-0001',
        woredas: [
          { id: WOREDA_A, name: "Ada'a", zone: 'East Shewa', region: 'Oromia' },
        ],
      });
    });

    it('rejects a request without a token (401)', async () => {
      await http.get('/v1/me/profile').expect(401);
    });
  });

  describe('PATCH /v1/me/profile', () => {
    it('updates the farmer name and woreda, and /me follows (F07)', async () => {
      const res = await asFarmer(http.patch('/v1/me/profile'))
        .send({ fullName: '  Almaz B. ', woredaId: WOREDA_B })
        .expect(200);
      expect(res.body).toMatchObject({
        fullName: 'Almaz B.',
        woredas: [
          { id: WOREDA_B, name: 'Dugda', zone: 'East Shewa', region: 'Oromia' },
        ],
      });
      const me = await asFarmer(http.get('/v1/me')).expect(200);
      expect(body(me).woredaIds).toEqual([WOREDA_B]);
    });

    it('changes the phone number used to sign in', async () => {
      const next = randomPhone();
      await asFarmer(http.patch('/v1/me/profile'))
        .send({ phone: next })
        .expect(200);
      farmerPhone = next;
      await login(next, farmerPassword);
    });

    it('rejects a phone that belongs to another account (409 PHONE_TAKEN)', async () => {
      const res = await asFarmer(http.patch('/v1/me/profile'))
        .send({ phone: workerPhone })
        .expect(409);
      expect(body(res).code).toBe('PHONE_TAKEN');
    });

    it('returns fieldErrors for a bad phone, a region id and unknown fields', async () => {
      const bad = await asFarmer(http.patch('/v1/me/profile'))
        .send({ phone: '12345', woredaId: OROMIA })
        .expect(400);
      expect(Object.keys(body(bad).fieldErrors ?? {}).sort()).toEqual([
        'phone',
        'woredaId',
      ]);

      const unknown = await asFarmer(http.patch('/v1/me/profile'))
        .send({ role: 'extension_worker' })
        .expect(400);
      expect(Object.keys(body(unknown).fieldErrors ?? {})).toEqual(['role']);
    });

    it('does not let a worker change their woreda (E06)', async () => {
      const res = await asWorker(http.patch('/v1/me/profile'))
        .send({ woredaId: WOREDA_B })
        .expect(400);
      expect(body(res).fieldErrors).toEqual({
        woredaId: ['Ask your office to change your woreda.'],
      });
    });

    it('lets a worker change their name', async () => {
      const res = await asWorker(http.patch('/v1/me/profile'))
        .send({ fullName: 'Worku T.' })
        .expect(200);
      expect(res.body).toMatchObject({
        fullName: 'Worku T.',
        staffId: 'EW-E2E-0001',
      });
    });
  });

  describe('POST /v1/me/password (F08/E07)', () => {
    it('rejects a wrong current password with 400, keeping the session', async () => {
      const res = await asFarmer(http.post('/v1/me/password'))
        .send({
          currentPassword: 'not-my-password',
          newPassword: 'farmer-new-pass-1',
        })
        .expect(400);
      expect(Object.keys(body(res).fieldErrors ?? {})).toEqual([
        'currentPassword',
      ]);
      await asFarmer(http.get('/v1/me')).expect(200);
    });

    it('rejects a short new password', async () => {
      const res = await asFarmer(http.post('/v1/me/password'))
        .send({ currentPassword: farmerPassword, newPassword: 'short' })
        .expect(400);
      expect(body(res).fieldErrors?.newPassword).toEqual([
        'Use at least 8 characters.',
      ]);
    });

    it('changes the password: the new one signs in, the old one does not', async () => {
      await asFarmer(http.post('/v1/me/password'))
        .send({
          currentPassword: farmerPassword,
          newPassword: 'farmer-new-pass-1',
        })
        .expect(204);
      await login(farmerPhone, 'farmer-new-pass-1');
      await http
        .post('/v1/auth/login/password')
        .send({ phone: farmerPhone, password: farmerPassword })
        .expect(401);
    });
  });
});
