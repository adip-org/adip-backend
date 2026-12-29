import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import request from 'supertest';
import type { App } from 'supertest/types';
import { Client } from 'pg';
import { configureApp, parseServiceCredentials } from '@app/common';
import { NotificationsModule } from '../src/notifications.module';
import { PushSender, type PushMessage } from '../src/push/push-sender';

/** Stands in for FCM: records sends and can report tokens as unregistered. */
class RecordingSender extends PushSender {
  readonly enabled = true;
  calls: { tokens: string[]; message: PushMessage; stored: boolean }[] = [];
  invalid: string[] = [];

  async send(tokens: string[], message: PushMessage) {
    // Proves the push runs after the inbox row is committed.
    const stored = await rowExists(message.data.notificationId);
    this.calls.push({ tokens, message, stored });
    return { invalidTokens: this.invalid };
  }
}

const FARMER_A = '00000000-0000-4000-8000-000000000001';
const FARMER_B = '00000000-0000-4000-8000-000000000002';
const WORKER = '00000000-0000-4000-8000-000000000003';
const PREFIX = 'e2e-push-';

async function admin<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({
    connectionString: process.env.MIGRATION_DATABASE_URL,
  });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

const rowExists = (id: string) =>
  admin(async (c) => {
    const r = await c.query(
      'SELECT 1 FROM notifications.notifications WHERE id = $1',
      [id],
    );
    return r.rowCount === 1;
  });

const tokensOf = (userId: string) =>
  admin(async (c) => {
    const r = await c.query<{ token: string }>(
      `SELECT token FROM notifications.device_tokens
        WHERE user_id = $1 AND token LIKE $2 ORDER BY token`,
      [userId, `${PREFIX}%`],
    );
    return r.rows.map((x) => x.token);
  });

const cleanup = () =>
  admin(async (c) => {
    await c.query(
      'DELETE FROM notifications.device_tokens WHERE token LIKE $1',
      [`${PREFIX}%`],
    );
    await c.query(
      `DELETE FROM notifications.notifications WHERE event_id::text LIKE '50000000-%'`,
    );
  });

describe('push device tokens and dispatch (e2e, PostgreSQL)', () => {
  let app: INestApplication<App>;
  let http: ReturnType<typeof request>;
  const sender = new RecordingSender();
  let farmerA: string;
  let farmerB: string;
  let worker: string;
  let expertReview: string;

  const put = (token: string | undefined, body: object) => {
    const req = http.put('/v1/notifications/device-tokens').send(body);
    if (token) req.set('Authorization', `Bearer ${token}`);
    return req;
  };
  const del = (token: string, deviceToken: string) =>
    http
      .delete(
        `/v1/notifications/device-tokens/${encodeURIComponent(deviceToken)}`,
      )
      .set('Authorization', `Bearer ${token}`);
  const replied = (n: number, recipientId: string) =>
    http
      .post('/v1/internal/events/worker-replied')
      .set('X-Service-Token', expertReview)
      .send({
        eventId: `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
        caseId: `60000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
        replyId: `70000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
        recipientId,
        occurredAt: '2026-03-01T09:00:00.000Z',
      });

  beforeAll(async () => {
    await cleanup();
    const moduleRef = await Test.createTestingModule({
      imports: [NotificationsModule],
    })
      .overrideProvider(PushSender)
      .useValue(sender)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());

    const config = app.get(ConfigService);
    const opts: JwtSignOptions = {
      privateKey: config.getOrThrow<string>('JWT_PRIVATE_KEY'),
      algorithm: 'RS256',
      issuer: config.get<string>('JWT_ISSUER', 'adip-auth'),
      audience: config.get<string>('JWT_AUDIENCE', 'adip-api'),
      expiresIn: 3600,
    };
    const jwt = new JwtService({});
    farmerA = await jwt.signAsync({ sub: FARMER_A, role: 'farmer' }, opts);
    farmerB = await jwt.signAsync({ sub: FARMER_B, role: 'farmer' }, opts);
    worker = await jwt.signAsync(
      { sub: WORKER, role: 'extension_worker' },
      opts,
    );
    expertReview =
      parseServiceCredentials(
        config.get<string>('INTERNAL_SERVICE_CREDENTIALS'),
      )
        .get('expert-review')
        ?.toString() ?? '';
  });

  afterAll(async () => {
    await app?.close();
    await cleanup();
  });

  beforeEach(async () => {
    sender.calls = [];
    sender.invalid = [];
    await cleanup();
  });

  describe('PUT /v1/notifications/device-tokens', () => {
    it('registers the token for the signed-in farmer (idempotent)', async () => {
      const body = { token: `${PREFIX}a1`, platform: 'android' };
      await put(farmerA, body).expect(204);
      await put(farmerA, body).expect(204);
      expect(await tokensOf(FARMER_A)).toEqual([`${PREFIX}a1`]);
    });

    it('moves a token to the account that registered it last', async () => {
      await put(farmerA, {
        token: `${PREFIX}shared`,
        platform: 'android',
      }).expect(204);
      await put(farmerB, {
        token: `${PREFIX}shared`,
        platform: 'android',
      }).expect(204);
      expect(await tokensOf(FARMER_A)).toEqual([]);
      expect(await tokensOf(FARMER_B)).toEqual([`${PREFIX}shared`]);
    });

    it('rejects a bad body with field errors', async () => {
      const res = await put(farmerA, {
        token: 'has space',
        platform: 'pager',
      }).expect(400);
      const body = res.body as { fieldErrors: Record<string, string[]> };
      expect(Object.keys(body.fieldErrors).sort()).toEqual([
        'platform',
        'token',
      ]);
    });

    it('needs a farmer token', async () => {
      await put(undefined, { token: `${PREFIX}x`, platform: 'android' }).expect(
        401,
      );
      await put(worker, { token: `${PREFIX}x`, platform: 'android' }).expect(
        403,
      );
    });
  });

  describe('DELETE /v1/notifications/device-tokens/:token', () => {
    it("removes the caller's token and ignores other users' tokens", async () => {
      await put(farmerA, { token: `${PREFIX}a2`, platform: 'android' }).expect(
        204,
      );
      await del(farmerB, `${PREFIX}a2`).expect(204);
      expect(await tokensOf(FARMER_A)).toEqual([`${PREFIX}a2`]);
      await del(farmerA, `${PREFIX}a2`).expect(204);
      await del(farmerA, `${PREFIX}a2`).expect(204);
      expect(await tokensOf(FARMER_A)).toEqual([]);
    });
  });

  describe('worker-replied push', () => {
    it('pushes generic text to the recipient after the row is stored, once', async () => {
      await put(farmerA, { token: `${PREFIX}a3`, platform: 'android' }).expect(
        204,
      );
      await put(farmerB, { token: `${PREFIX}b3`, platform: 'android' }).expect(
        204,
      );

      await replied(1, FARMER_A).expect(204);
      await replied(1, FARMER_A).expect(204); // retry: no second push

      expect(sender.calls).toHaveLength(1);
      const [call] = sender.calls;
      expect(call.tokens).toEqual([`${PREFIX}a3`]);
      expect(call.stored).toBe(true);
      expect(call.message.title).toBe('Expert replied');
      expect(call.message.body).toBe('Your crop report has a reply.');
      expect(call.message.data.caseId).toBe(
        '60000000-0000-4000-8000-000000000001',
      );
      expect(Object.keys(call.message.data).sort()).toEqual([
        'caseId',
        'notificationId',
      ]);
    });

    it('removes tokens FCM reports as unregistered', async () => {
      await put(farmerA, {
        token: `${PREFIX}live`,
        platform: 'android',
      }).expect(204);
      await put(farmerA, {
        token: `${PREFIX}dead`,
        platform: 'android',
      }).expect(204);
      sender.invalid = [`${PREFIX}dead`];

      await replied(2, FARMER_A).expect(204);

      expect(await tokensOf(FARMER_A)).toEqual([`${PREFIX}live`]);
    });

    it('still stores the notification when the farmer has no device', async () => {
      await replied(3, FARMER_A).expect(204);
      expect(sender.calls).toHaveLength(0);
    });
  });
});
