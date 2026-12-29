/**
 * Auth HTTP tests against the REAL local database (T01, T02).
 * Needs: `npm run setup:env`, `docker compose up -d postgres`, `npm run db:seed`.
 */
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApp, parseServiceCredentials } from '@app/common';
import { AuthModule } from '../src/auth.module';

const FARMER_A = '00000000-0000-4000-8000-000000000001';
const EXPERT_A = '00000000-0000-4000-8000-000000000003';
const WOREDA_A = '00000000-0000-4000-8000-000000000011';

interface ErrorBody {
  statusCode: number;
  code: string;
  message: string;
  fieldErrors?: Record<string, string[]>;
}
interface SessionBody {
  accessToken: string;
  user: { id: string; role: string; woredaIds: string[] };
}
const errorBody = (res: request.Response) => res.body as ErrorBody;
const sessionBody = (res: request.Response) => res.body as SessionBody;

describe('auth service (e2e, real database)', () => {
  let app: INestApplication<App>;
  let http: ReturnType<typeof request>;
  const password = () => process.env.DEMO_PASSWORD as string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AuthModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
  });

  afterAll(async () => {
    await app.close();
  });

  const login = (phone: string, pwd = password()) =>
    http.post('/v1/auth/login/password').send({ phone, password: pwd });

  it('GET /health reports the database', async () => {
    await http
      .get('/health')
      .expect(200, { status: 'ok', service: 'auth', database: 'ok' });
  });

  describe('POST /v1/auth/login/password', () => {
    it('signs in farmer-a and returns the Session DTO', async () => {
      const res = await login('0900000001').expect(200);
      expect(res.body).toEqual({
        accessToken: expect.any(String) as unknown,
        expiresIn: 3600,
        user: { id: FARMER_A, role: 'farmer', woredaIds: [WOREDA_A] },
      });
      expect(res.headers['x-request-id']).toBeDefined();
    });

    it('signs in expert-a with their assigned woreda', async () => {
      const res = await login('+251900000003').expect(200);
      expect(sessionBody(res).user).toEqual({
        id: EXPERT_A,
        role: 'extension_worker',
        woredaIds: [WOREDA_A],
      });
    });

    it.each([
      ['wrong password', '0900000001', 'wrong-password-123'],
      ['unknown phone', '0900000099', 'whatever-123'],
    ])('rejects %s with the generic 401 envelope', async (_c, phone, pwd) => {
      const res = await login(phone, pwd).expect(401);
      expect(res.body).toEqual({
        statusCode: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Phone number or password is incorrect.',
        requestId: expect.any(String) as unknown,
      });
    });

    it('returns 400 fieldErrors without echoing values', async () => {
      const res = await http
        .post('/v1/auth/login/password')
        .send({ phone: '', password: 'secret-value', role: 'farmer' })
        .expect(400);
      expect(errorBody(res).code).toBe('VALIDATION_ERROR');
      expect(Object.keys(errorBody(res).fieldErrors ?? {}).sort()).toEqual([
        'phone',
        'role',
      ]);
      expect(JSON.stringify(res.body)).not.toContain('secret-value');
    });
  });

  describe('GET /v1/me and POST /v1/auth/logout', () => {
    it('returns the current user for a valid token', async () => {
      const token = sessionBody(await login('0900000001')).accessToken;
      await http
        .get('/v1/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200, { id: FARMER_A, role: 'farmer', woredaIds: [WOREDA_A] });
    });

    it.each([
      ['no token', undefined],
      ['garbage token', 'Bearer not.a.token'],
      ['wrong scheme', 'Basic abc'],
    ])('rejects %s with 401', async (_c, header) => {
      const req = http.get('/v1/me');
      if (header) req.set('Authorization', header);
      const res = await req.expect(401);
      expect(errorBody(res).statusCode).toBe(401);
    });

    it('rejects a token whose signature was tampered with', async () => {
      const token: string = sessionBody(await login('0900000001')).accessToken;
      const [h, p, s] = token.split('.');
      const flipped = s.slice(0, -2) + (s.endsWith('AA') ? 'BB' : 'AA');
      await http
        .get('/v1/me')
        .set('Authorization', `Bearer ${h}.${p}.${flipped}`)
        .expect(401);
    });

    it('logout returns 204 with a valid token', async () => {
      const token = sessionBody(await login('0900000002')).accessToken;
      await http
        .post('/v1/auth/logout')
        .set('Authorization', `Bearer ${token}`)
        .expect(204);
    });
  });

  describe('GET /v1/internal/users/:id', () => {
    const tokenFor = (caller: string) => {
      const creds = parseServiceCredentials(
        process.env.INTERNAL_SERVICE_CREDENTIALS,
      );
      return creds.get(caller)?.toString() ?? '';
    };

    it('returns identity to an allowed service', async () => {
      await http
        .get(`/v1/internal/users/${EXPERT_A}`)
        .set('X-Service-Token', tokenFor('expert-review'))
        .expect(200, {
          id: EXPERT_A,
          role: 'extension_worker',
          woredaIds: [WOREDA_A],
        });
    });

    it('rejects a user JWT and a wrong token with 401', async () => {
      const token = sessionBody(await login('0900000001')).accessToken;
      await http
        .get(`/v1/internal/users/${EXPERT_A}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(401);
      await http
        .get(`/v1/internal/users/${EXPERT_A}`)
        .set('X-Service-Token', 'x'.repeat(32))
        .expect(401);
    });

    it('returns 404 for an unknown user', async () => {
      await http
        .get('/v1/internal/users/00000000-0000-4000-8000-000000000099')
        .set('X-Service-Token', tokenFor('crop-reporting'))
        .expect(404);
    });

    describe('GET /v1/internal/users/:id/sms-contact (CR-005)', () => {
      it("gives notifications only the farmer's phone", async () => {
        await http
          .get(`/v1/internal/users/${FARMER_A}/sms-contact`)
          .set('X-Service-Token', tokenFor('notifications'))
          .expect(200, { phone: '+251900000001' });
      });

      it('is forbidden to every other service', async () => {
        await http
          .get(`/v1/internal/users/${FARMER_A}/sms-contact`)
          .set('X-Service-Token', tokenFor('expert-review'))
          .expect(403);
      });

      it('is 404 for an extension worker', async () => {
        await http
          .get(`/v1/internal/users/${EXPERT_A}/sms-contact`)
          .set('X-Service-Token', tokenFor('notifications'))
          .expect(404);
      });
    });
  });

  it('rate-limits repeated login attempts with 429', async () => {
    let status = 0;
    for (let i = 0; i < 15 && status !== 429; i++) {
      status = (await login('0900000001', 'wrong-password-123')).status;
    }
    expect(status).toBe(429);
  });
});
