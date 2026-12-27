import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import request from 'supertest';
import type { App } from 'supertest/types';
import { Client } from 'pg';
import { configureApp, parseServiceCredentials } from '@app/common';
import { NotificationsModule } from '../src/notifications.module';

interface ErrorBody {
  statusCode: number;
  code: string;
  message: string;
  fieldErrors?: Record<string, string[]>;
  requestId: string;
}

interface NotificationBody {
  id: string;
  caseId: string;
  message: string;
  readAt: string | null;
  createdAt: string;
}

interface NotificationPageBody {
  items: NotificationBody[];
  nextCursor: string | null;
  unreadCount: number;
}

const FARMER_A = '00000000-0000-4000-8000-000000000001';
const FARMER_B = '00000000-0000-4000-8000-000000000002';
const FARMER_C = '00000000-0000-4000-8000-000000000005';
const WORKER = '00000000-0000-4000-8000-000000000003';

const ids = {
  event: (n: number) =>
    `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  case: (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  reply: (n: number) =>
    `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
};

function requireEnv(config: ConfigService, key: string): string {
  const value = config.get<string>(key);
  if (!value) {
    throw new Error(
      `Missing ${key}. Run \`npm run setup:env\` so .env contains required test credentials.`,
    );
  }
  return value;
}

describe('notifications HTTP (e2e, PostgreSQL)', () => {
  let app: INestApplication<App> | undefined;
  let http: ReturnType<typeof request>;
  let farmerAToken: string;
  let farmerBToken: string;
  let farmerCToken: string;
  let workerToken: string;
  let expertReviewToken: string;
  let otherCallerToken: string;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  const eventPayload = (overrides: Record<string, unknown> = {}) => ({
    eventId: ids.event(1),
    caseId: ids.case(1),
    replyId: ids.reply(1),
    recipientId: FARMER_A,
    occurredAt: '2026-03-01T09:00:00.000Z',
    ...overrides,
  });

  const postEvent = (payload: Record<string, unknown>, token?: string) => {
    const req = http.post('/v1/internal/events/worker-replied').send(payload);
    if (token) req.set('X-Service-Token', token);
    return req;
  };

  const listNotifications = (
    token?: string,
    query?: Record<string, string>,
  ) => {
    const req = http.get('/v1/notifications');
    if (token) req.set(auth(token));
    if (query) req.query(query);
    return req;
  };

  const markRead = (notificationId: string, token?: string) => {
    const req = http.post(`/v1/notifications/${notificationId}/read`);
    if (token) req.set(auth(token));
    return req;
  };

  const createNotificationFor = async (
    recipientId: string,
    n: number,
    occurredAt = `2026-03-01T09:${String(n % 60).padStart(2, '0')}:00.000Z`,
  ) => {
    await postEvent(
      eventPayload({
        eventId: ids.event(n),
        caseId: ids.case(n),
        replyId: ids.reply(n),
        recipientId,
        occurredAt,
      }),
      expertReviewToken,
    ).expect(204);
  };

  const clearInbox = async () => {
    const admin = new Client({
      connectionString: process.env.MIGRATION_DATABASE_URL,
    });
    await admin.connect();
    try {
      await admin.query(
        `DELETE FROM notifications.notifications
         WHERE recipient_id = ANY($1::uuid[])`,
        [[FARMER_A, FARMER_B, FARMER_C]],
      );
    } finally {
      await admin.end();
    }
  };

  beforeAll(async () => {
    await clearInbox();
    const moduleRef = await Test.createTestingModule({
      imports: [NotificationsModule],
    }).compile();

    const createdApp = moduleRef.createNestApplication();
    try {
      configureApp(createdApp);
      await createdApp.init();
      app = createdApp;
      http = request(app.getHttpServer());

      const config = app.get(ConfigService);
      const jwt = new JwtService({});

      const privateKey = requireEnv(config, 'JWT_PRIVATE_KEY');
      const issuer = config.get<string>('JWT_ISSUER', 'adip-auth');
      const audience = config.get<string>('JWT_AUDIENCE', 'adip-api');
      const signOpts: JwtSignOptions = {
        privateKey,
        algorithm: 'RS256',
        issuer,
        audience,
        expiresIn: 3600,
      };

      farmerAToken = await jwt.signAsync(
        { sub: FARMER_A, role: 'farmer' },
        signOpts,
      );
      farmerBToken = await jwt.signAsync(
        { sub: FARMER_B, role: 'farmer' },
        signOpts,
      );
      farmerCToken = await jwt.signAsync(
        { sub: FARMER_C, role: 'farmer' },
        signOpts,
      );
      workerToken = await jwt.signAsync(
        { sub: WORKER, role: 'extension_worker' },
        signOpts,
      );

      const credentials = parseServiceCredentials(
        config.get<string>('INTERNAL_SERVICE_CREDENTIALS'),
      );
      expertReviewToken = credentials.get('expert-review')?.toString() ?? '';
      const otherCaller = Array.from(credentials.keys()).find(
        (caller) => caller !== 'expert-review',
      );
      otherCallerToken = otherCaller
        ? (credentials.get(otherCaller)?.toString() ?? '')
        : '';

      if (!expertReviewToken) {
        throw new Error(
          'Missing expert-review service credential in INTERNAL_SERVICE_CREDENTIALS.',
        );
      }
      if (!otherCallerToken) {
        throw new Error(
          'Missing a non-expert-review service credential in INTERNAL_SERVICE_CREDENTIALS for forbidden-caller test.',
        );
      }
    } catch (err) {
      await createdApp.close();
      throw err;
    }
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    await clearInbox();
  });

  describe('POST /v1/internal/events/worker-replied', () => {
    it('accepts a new event and returns 204', async () => {
      const res = await postEvent(
        eventPayload({
          eventId: ids.event(101),
          caseId: ids.case(101),
          replyId: ids.reply(101),
          recipientId: FARMER_A,
        }),
        expertReviewToken,
      ).expect(204);

      expect(res.body).toEqual({});
    });

    it('replays an identical event and returns 204', async () => {
      const payload = eventPayload({
        eventId: ids.event(102),
        caseId: ids.case(102),
        replyId: ids.reply(102),
        recipientId: FARMER_A,
      });

      await postEvent(payload, expertReviewToken).expect(204);
      await postEvent(payload, expertReviewToken).expect(204);

      const list = await listNotifications(farmerAToken).expect(200);
      const body = list.body as NotificationPageBody;
      const matches = body.items.filter(
        (item) => item.caseId === ids.case(102),
      );
      expect(matches).toHaveLength(1);
    });

    it.each([
      ['caseId', { caseId: ids.case(999) }, 110],
      ['replyId', { replyId: ids.reply(999) }, 111],
      ['recipientId', { recipientId: FARMER_B }, 112],
      ['occurredAt', { occurredAt: '2026-03-01T09:05:00.000Z' }, 113],
    ])(
      'returns 409 when same eventId is replayed with different %s',
      async (_field, changed, n) => {
        const eventId = ids.event(n);
        const base = eventPayload({
          eventId,
          caseId: ids.case(n),
          replyId: ids.reply(n),
          recipientId: FARMER_A,
        });

        await postEvent(base, expertReviewToken).expect(204);
        const res = await postEvent(
          { ...base, ...changed },
          expertReviewToken,
        ).expect(409);

        const body = res.body as ErrorBody;
        expect(body.statusCode).toBe(409);
        expect(body.code).toBe('CONFLICT');
        expect(body.requestId).toEqual(expect.any(String));
      },
    );

    it('returns 401 when service token is missing', async () => {
      const res = await postEvent(
        eventPayload({
          eventId: ids.event(120),
          caseId: ids.case(120),
          replyId: ids.reply(120),
        }),
      ).expect(401);

      expect((res.body as ErrorBody).statusCode).toBe(401);
    });

    it('returns 401 when service token is invalid', async () => {
      const res = await postEvent(
        eventPayload({
          eventId: ids.event(121),
          caseId: ids.case(121),
          replyId: ids.reply(121),
        }),
        'not-a-real-service-token',
      ).expect(401);

      expect((res.body as ErrorBody).code).toBe('UNAUTHENTICATED');
    });

    it('returns 403 for a valid non-allowed caller token', async () => {
      const res = await postEvent(
        eventPayload({
          eventId: ids.event(122),
          caseId: ids.case(122),
          replyId: ids.reply(122),
        }),
        otherCallerToken,
      ).expect(403);

      expect((res.body as ErrorBody).code).toBe('FORBIDDEN');
    });

    it('returns 400 for invalid UUID or timestamp', async () => {
      const res = await postEvent(
        eventPayload({
          eventId: 'not-a-uuid',
          caseId: ids.case(123),
          replyId: ids.reply(123),
          occurredAt: 'not-a-date',
        }),
        expertReviewToken,
      ).expect(400);

      const body = res.body as ErrorBody;
      expect(body.statusCode).toBe(400);
      expect(body.code).toBe('VALIDATION_ERROR');
      expect(body.fieldErrors).toEqual(expect.any(Object));
      expect(body.requestId).toEqual(expect.any(String));
    });

    it('returns 400 when body has an unexpected property', async () => {
      const res = await postEvent(
        {
          ...eventPayload({
            eventId: ids.event(124),
            caseId: ids.case(124),
            replyId: ids.reply(124),
          }),
          unexpected: 'nope',
        },
        expertReviewToken,
      ).expect(400);

      const body = res.body as ErrorBody;
      expect(body.code).toBe('VALIDATION_ERROR');
      expect(body.fieldErrors).toHaveProperty('unexpected');
    });
  });

  describe('GET /v1/notifications', () => {
    beforeAll(async () => {
      await createNotificationFor(FARMER_A, 201, '2026-03-01T08:00:00.000Z');
      await createNotificationFor(FARMER_A, 202, '2026-03-01T08:01:00.000Z');
      await createNotificationFor(FARMER_B, 203, '2026-03-01T08:02:00.000Z');
      await createNotificationFor(FARMER_C, 301, '2026-03-01T07:00:00.000Z');
      await createNotificationFor(FARMER_C, 302, '2026-03-01T07:01:00.000Z');
      await createNotificationFor(FARMER_C, 303, '2026-03-01T07:02:00.000Z');
    });

    it('returns 200 with items, nextCursor, and unreadCount for a farmer', async () => {
      const res = await listNotifications(farmerAToken).expect(200);
      const body = res.body as NotificationPageBody;

      expect(Array.isArray(body.items)).toBe(true);
      expect(body).toHaveProperty('nextCursor');
      expect(typeof body.unreadCount).toBe('number');
    });

    it('returns only public notification fields', async () => {
      const res = await listNotifications(farmerAToken).expect(200);
      const body = res.body as NotificationPageBody;
      const item = body.items[0] as unknown as Record<string, unknown>;

      expect(Object.keys(item).sort()).toEqual([
        'caseId',
        'createdAt',
        'id',
        'message',
        'readAt',
      ]);
      expect(item).not.toHaveProperty('eventId');
      expect(item).not.toHaveProperty('replyId');
      expect(item).not.toHaveProperty('recipientId');
      expect(item).not.toHaveProperty('occurredAt');
    });

    it('shows farmer A only their own notifications', async () => {
      const res = await listNotifications(farmerAToken).expect(200);
      const body = res.body as NotificationPageBody;
      const caseIds = body.items.map((item) => item.caseId);

      expect(caseIds).toContain(ids.case(201));
      expect(caseIds).toContain(ids.case(202));
      expect(caseIds).not.toContain(ids.case(203));
    });

    it('does not show farmer B notifications belonging to farmer A', async () => {
      const res = await listNotifications(farmerBToken).expect(200);
      const body = res.body as NotificationPageBody;
      const caseIds = body.items.map((item) => item.caseId);

      expect(caseIds).toContain(ids.case(203));
      expect(caseIds).not.toContain(ids.case(201));
      expect(caseIds).not.toContain(ids.case(202));
    });

    it('paginates with limit and returns usable nextCursor', async () => {
      const first = await listNotifications(farmerCToken, {
        limit: '2',
      }).expect(200);
      const firstBody = first.body as NotificationPageBody;

      expect(firstBody.items).toHaveLength(2);
      expect(firstBody.nextCursor).toEqual(expect.any(String));

      const second = await listNotifications(farmerCToken, {
        limit: '2',
        cursor: firstBody.nextCursor as string,
      }).expect(200);
      const secondBody = second.body as NotificationPageBody;

      const combined = [...firstBody.items, ...secondBody.items];
      const firstIds = firstBody.items.map((item) => item.id);
      const secondIds = secondBody.items.map((item) => item.id);

      expect(secondBody.items.length).toBeGreaterThan(0);
      expect(firstIds.some((id) => secondIds.includes(id))).toBe(false);

      const expectedOrder = [...combined]
        .sort((a, b) => {
          const createdAtDiff =
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
          if (createdAtDiff !== 0) return createdAtDiff;
          return b.id.localeCompare(a.id);
        })
        .map((item) => item.id);
      expect(combined.map((item) => item.id)).toEqual(expectedOrder);
    });

    it('uses first-page fallback for malformed cursor', async () => {
      const firstPage = await listNotifications(farmerCToken).expect(200);
      const malformed = await listNotifications(farmerCToken, {
        cursor: 'not-a-valid-cursor',
      }).expect(200);

      const firstBody = firstPage.body as NotificationPageBody;
      const malformedBody = malformed.body as NotificationPageBody;
      expect(malformedBody.items.map((i) => i.id)).toEqual(
        firstBody.items.map((i) => i.id),
      );
    });

    it.each([
      ['limit=0', { limit: '0' }],
      ['limit=101', { limit: '101' }],
      ['non-numeric limit', { limit: 'abc' }],
    ])('returns 400 for invalid limit (%s)', async (_name, query) => {
      const res = await listNotifications(farmerAToken, query).expect(400);
      const body = res.body as ErrorBody;
      expect(body.code).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for unexpected query parameter', async () => {
      const res = await listNotifications(farmerAToken, {
        unexpected: 'value',
      }).expect(400);
      const body = res.body as ErrorBody;
      expect(body.code).toBe('VALIDATION_ERROR');
      expect(body.fieldErrors).toHaveProperty('unexpected');
    });

    it('returns 401 when JWT is missing', async () => {
      await listNotifications().expect(401);
    });

    it('returns 401 when JWT is invalid', async () => {
      await listNotifications('not-a-jwt').expect(401);
    });

    it('returns 403 for a valid non-farmer role', async () => {
      const res = await listNotifications(workerToken).expect(403);
      expect((res.body as ErrorBody).code).toBe('FORBIDDEN');
    });
  });

  describe('POST /v1/notifications/:notificationId/read', () => {
    it('marks own notification as read and preserves readAt on repeat', async () => {
      await createNotificationFor(FARMER_A, 401, '2026-03-01T06:00:00.000Z');
      const list = await listNotifications(farmerAToken).expect(200);
      const body = list.body as NotificationPageBody;
      const target = body.items.find((item) => item.caseId === ids.case(401));
      expect(target).toBeDefined();

      const firstRead = await markRead(
        (target as NotificationBody).id,
        farmerAToken,
      ).expect(200);
      const firstBody = firstRead.body as NotificationBody;
      expect(firstBody.readAt).toEqual(expect.any(String));
      expect(Number.isNaN(Date.parse(firstBody.readAt as string))).toBe(false);

      const secondRead = await markRead(
        (target as NotificationBody).id,
        farmerAToken,
      ).expect(200);
      const secondBody = secondRead.body as NotificationBody;
      expect(secondBody.readAt).toBe(firstBody.readAt);
    });

    it('returns 404 when farmer B reads farmer A notification', async () => {
      await createNotificationFor(FARMER_A, 402, '2026-03-01T06:01:00.000Z');
      const list = await listNotifications(farmerAToken).expect(200);
      const body = list.body as NotificationPageBody;
      const target = body.items.find((item) => item.caseId === ids.case(402));
      expect(target).toBeDefined();

      const res = await markRead(
        (target as NotificationBody).id,
        farmerBToken,
      ).expect(404);
      expect((res.body as ErrorBody).code).toBe('NOT_FOUND');

      const ownerRead = await markRead(
        (target as NotificationBody).id,
        farmerAToken,
      ).expect(200);
      const ownerBody = ownerRead.body as NotificationBody;
      expect(ownerBody.readAt).toEqual(expect.any(String));
      expect(Number.isNaN(Date.parse(ownerBody.readAt as string))).toBe(false);
    });

    it('returns 404 for nonexistent notification', async () => {
      const res = await markRead(
        '40000000-0000-4000-8000-000000000099',
        farmerAToken,
      ).expect(404);
      expect((res.body as ErrorBody).code).toBe('NOT_FOUND');
    });

    it('returns 400 for invalid notification UUID', async () => {
      const res = await markRead('not-a-uuid', farmerAToken).expect(400);
      expect((res.body as ErrorBody).code).toBe('VALIDATION_ERROR');
    });

    it('returns 401 when JWT is missing', async () => {
      await markRead('40000000-0000-4000-8000-000000000001').expect(401);
    });

    it('returns 401 when JWT is invalid', async () => {
      await markRead(
        '40000000-0000-4000-8000-000000000001',
        'not-a-jwt',
      ).expect(401);
    });

    it('returns 403 for a valid non-farmer role', async () => {
      const res = await markRead(
        '40000000-0000-4000-8000-000000000001',
        workerToken,
      ).expect(403);
      expect((res.body as ErrorBody).code).toBe('FORBIDDEN');
    });

    it('decreases unreadCount after marking a notification as read', async () => {
      await createNotificationFor(FARMER_B, 501, '2026-03-01T05:00:00.000Z');
      await createNotificationFor(FARMER_B, 502, '2026-03-01T05:01:00.000Z');

      const before = await listNotifications(farmerBToken).expect(200);
      const beforeBody = before.body as NotificationPageBody;
      const target = beforeBody.items.find(
        (item) => item.caseId === ids.case(501),
      );
      expect(target).toBeDefined();
      expect(beforeBody.unreadCount).toBeGreaterThan(0);

      await markRead((target as NotificationBody).id, farmerBToken).expect(200);

      const after = await listNotifications(farmerBToken).expect(200);
      const afterBody = after.body as NotificationPageBody;
      expect(afterBody.unreadCount).toBe(beforeBody.unreadCount - 1);
    });
  });
});
