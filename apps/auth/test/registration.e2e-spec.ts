/**
 * Self-registration HTTP tests against the REAL local database.
 * Needs: `npm run setup:env`, `docker compose up -d postgres`, `npm run db:seed`.
 * Test users and invite codes get random values and are deleted afterwards.
 */
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApp } from '@app/common';
import { AuthModule } from '../src/auth.module';

// Fixture woredas map to real ones: woreda-a = Ada'a, woreda-b = Dugda (East Shewa, Oromia).
const WOREDA_A = '00000000-0000-4000-8000-000000000011';
const WOREDA_B = '00000000-0000-4000-8000-000000000012';

interface Area {
  id: string;
  name: string;
  level: string;
}
interface Body {
  code?: string;
  status?: string;
  accessToken?: string;
  fieldErrors?: Record<string, string[]>;
  items?: Area[];
  user?: { id: string; role: string; woredaIds: string[] };
}
const body = (res: request.Response) => res.body as Body;

/** Random synthetic number in the +2519 1x range (not a seeded demo number). */
const randomPhone = () =>
  `091${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`;
const normalized = (phone: string) => `+251${phone.slice(1)}`;

describe('auth registration (e2e, real database)', () => {
  let app: INestApplication<App>;
  let http: ReturnType<typeof request>;
  let db: Pool;
  const createdPhones: string[] = [];
  const createdCodes: string[] = [];

  /** Inserts a fresh invite code straight into the DB (what `npm run auth:invite` does). */
  async function newInviteCode(
    woredaId: string | null = null,
  ): Promise<string> {
    const hex = randomBytes(4).toString('hex').toUpperCase();
    const code = `${hex.slice(0, 4)}-${hex.slice(4)}`;
    await db.query(
      `INSERT INTO auth.invite_codes (code, woreda_id, issued_to) VALUES ($1, $2, 'e2e test')`,
      [code, woredaId],
    );
    createdCodes.push(code);
    return code;
  }

  const worker = (phone: string, inviteCode: string, woredaId = WOREDA_A) => ({
    fullName: 'Test Worker',
    phone,
    woredaId,
    inviteCode,
    password: 'worker-pass-123',
  });

  beforeAll(async () => {
    // This file makes many sign-ups in a minute; the limiter itself is tested for login.
    process.env.AUTH_SIGNUP_RATE_LIMIT = '100';
    const moduleRef = await Test.createTestingModule({
      imports: [AuthModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
    db = new Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
  });

  afterAll(async () => {
    const phones = createdPhones.map(normalized);
    await db.query('DELETE FROM auth.invite_codes WHERE code = ANY($1)', [
      createdCodes,
    ]);
    await db.query(
      `DELETE FROM auth.worker_assignments WHERE worker_id IN
         (SELECT id FROM auth.users WHERE phone_normalized = ANY($1))`,
      [phones],
    );
    await db.query('DELETE FROM auth.users WHERE phone_normalized = ANY($1)', [
      phones,
    ]);
    await db.end();
    await app.close();
  });

  describe('GET /v1/auth/areas (region › zone › woreda)', () => {
    it('walks from Oromia to East Shewa to the fixture woredas, without a token', async () => {
      const regions = body(await http.get('/v1/auth/areas').expect(200)).items!;
      expect(regions.every((r) => r.level === 'region')).toBe(true);
      expect(regions.map((r) => r.name)).toContain('Oromia');
      expect(regions.map((r) => r.name)).not.toContain('Contested');

      const oromia = regions.find((r) => r.name === 'Oromia')!;
      const zones = body(
        await http.get(`/v1/auth/areas?parentId=${oromia.id}`).expect(200),
      ).items!;
      expect(zones.every((z) => z.level === 'zone')).toBe(true);

      const eastShewa = zones.find((z) => z.name === 'East Shewa')!;
      const woredas = body(
        await http.get(`/v1/auth/areas?parentId=${eastShewa.id}`).expect(200),
      ).items!;
      expect(woredas).toEqual(
        expect.arrayContaining([
          { id: WOREDA_A, name: "Ada'a", level: 'woreda' },
          { id: WOREDA_B, name: 'Dugda', level: 'woreda' },
        ]),
      );
    });

    it('rejects a parentId that is not a UUID', async () => {
      await http.get('/v1/auth/areas?parentId=oromia').expect(400);
    });
  });

  describe('farmer sign-up', () => {
    const phone = randomPhone();
    createdPhones.push(phone);
    const signUp = {
      fullName: 'Test Farmer',
      phone,
      woredaId: WOREDA_A,
      password: 'test-pass-123',
    };

    it('creates the account and returns a session (201)', async () => {
      const res = await http
        .post('/v1/auth/register/farmer')
        .send(signUp)
        .expect(201);
      expect(body(res).user).toMatchObject({
        role: 'farmer',
        woredaIds: [WOREDA_A],
      });
      await http
        .get('/v1/me')
        .set('Authorization', `Bearer ${body(res).accessToken}`)
        .expect(200);
    });

    it('the same phone again is 409 PHONE_TAKEN', async () => {
      const res = await http
        .post('/v1/auth/register/farmer')
        .send(signUp)
        .expect(409);
      expect(body(res).code).toBe('PHONE_TAKEN');
    });
  });

  it('a zone or region is not accepted where a woreda is required', async () => {
    const regions = body(await http.get('/v1/auth/areas').expect(200)).items!;
    const res = await http
      .post('/v1/auth/register/farmer')
      .send({
        fullName: 'Test Farmer',
        phone: randomPhone(),
        woredaId: regions[0].id,
        password: 'test-pass-123',
      })
      .expect(400);
    expect(body(res).fieldErrors).toEqual({
      woredaId: ['Choose your woreda.'],
    });
  });

  describe('extension worker sign-up with invite codes', () => {
    it('valid code → pending; approve → signs in with the requested woreda', async () => {
      const phone = randomPhone();
      createdPhones.push(phone);
      const code = await newInviteCode(WOREDA_A);

      // Typed in lowercase without the dash: still accepted.
      const res = await http
        .post('/v1/auth/register/extension-worker')
        .send(worker(phone, code.toLowerCase().replace('-', '')))
        .expect(202);
      expect(body(res)).toEqual({ status: 'pending_approval' });

      const pending = await http
        .post('/v1/auth/login/password')
        .send({ phone, password: 'worker-pass-123' })
        .expect(403);
      expect(body(pending).code).toBe('ACCOUNT_PENDING_APPROVAL');

      // Same SQL as `npm run auth:approve`.
      await db.query(
        `WITH approved AS (
           UPDATE auth.users SET status = 'active'
            WHERE phone_normalized = $1 RETURNING id, requested_woreda_id)
         INSERT INTO auth.worker_assignments (worker_id, area_id)
         SELECT id, requested_woreda_id FROM approved`,
        [normalized(phone)],
      );
      const ok = await http
        .post('/v1/auth/login/password')
        .send({ phone, password: 'worker-pass-123' })
        .expect(200);
      expect(body(ok).user).toMatchObject({
        role: 'extension_worker',
        woredaIds: [WOREDA_A],
      });
    });

    it('a code works only once: the second staff member is refused', async () => {
      const code = await newInviteCode();
      const first = randomPhone();
      const second = randomPhone();
      createdPhones.push(first, second);

      await http
        .post('/v1/auth/register/extension-worker')
        .send(worker(first, code))
        .expect(202);
      const res = await http
        .post('/v1/auth/register/extension-worker')
        .send(worker(second, code))
        .expect(400);
      expect(body(res).fieldErrors).toEqual({
        inviteCode: ['This invite code is not valid.'],
      });
    });

    it('a code locked to another woreda is refused, and no account is left behind', async () => {
      const code = await newInviteCode(WOREDA_B);
      const phone = randomPhone();
      createdPhones.push(phone);

      await http
        .post('/v1/auth/register/extension-worker')
        .send(worker(phone, code, WOREDA_A))
        .expect(400);

      const { rowCount } = await db.query(
        'SELECT 1 FROM auth.users WHERE phone_normalized = $1',
        [normalized(phone)],
      );
      expect(rowCount).toBe(0);

      // The same person can still sign up with the right woreda.
      await http
        .post('/v1/auth/register/extension-worker')
        .send(worker(phone, code, WOREDA_B))
        .expect(202);
    });

    it('unknown or malformed codes are refused on the inviteCode field', async () => {
      for (const bad of ['ZZZZ-ZZZZ', 'nope']) {
        const res = await http
          .post('/v1/auth/register/extension-worker')
          .send(worker(randomPhone(), bad))
          .expect(400);
        expect(body(res).fieldErrors).toEqual({
          inviteCode: ['This invite code is not valid.'],
        });
      }
    });

    it('staffId is no longer accepted', async () => {
      const res = await http
        .post('/v1/auth/register/extension-worker')
        .send({ ...worker(randomPhone(), 'ABCD-EFGH'), staffId: 'EXT-1' })
        .expect(400);
      expect(Object.keys(body(res).fieldErrors ?? {})).toEqual(['staffId']);
    });
  });
});
