import { testJwtKeys } from './test-env';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import type { App } from 'supertest/types';
import ExcelJS from 'exceljs';
import { configureApp, DependencyUnavailableError } from '@app/common';
import { ReportManagementModule } from '../src/report-management.module';
import {
  CROP_CASES_ADAPTER,
  type CropCaseItem,
  type CropCasesAdapter,
} from '../src/reports/adapters/crop-cases.adapter';
import {
  IDENTITY_ADAPTER,
  type IdentityAdapter,
} from '../src/reports/adapters/identity.adapter';

const workerAId = '00000000-0000-4000-8000-000000000003';
const workerBId = '00000000-0000-4000-8000-000000000004';
const farmerAId = '00000000-0000-4000-8000-000000000001';
const woredaA = '00000000-0000-4000-8000-000000000011';
const woredaB = '00000000-0000-4000-8000-000000000012';

const casesByWoreda: Record<string, CropCaseItem[]> = {
  [woredaA]: [
    {
      id: '00000000-0000-4000-8000-000000000021',
      cropName: 'Maize',
      symptoms: 'Spots on lower leaves',
      status: 'answered',
      photoId: '00000000-0000-4000-8000-000000000051',
      referralPending: false,
      assessment: {
        outcome: 'uncertain',
        label: null,
        confidence: null,
        reason: 'uncertain',
      },
      workerReply: {
        id: '00000000-0000-4000-8000-000000000061',
        action: 'advise',
        message: 'Inspect field.',
        createdAt: '2026-12-09T10:05:00.000Z',
        caseId: '00000000-0000-4000-8000-000000000021',
      },
      createdAt: '2026-12-09T09:00:00.000Z',
      referredAt: '2026-12-09T09:05:00.000Z',
    },
    {
      id: '00000000-0000-4000-8000-000000000022',
      cropName: 'Wheat',
      symptoms: 'Rust on stem',
      status: 'referred',
      photoId: null,
      referralPending: false,
      assessment: null,
      workerReply: null,
      createdAt: '2026-12-09T08:00:00.000Z',
      referredAt: '2026-12-09T08:05:00.000Z',
    },
  ],
  [woredaB]: [
    {
      id: '00000000-0000-4000-8000-000000000024',
      cropName: 'Maize',
      symptoms: 'Woreda B case',
      status: 'referred',
      photoId: null,
      referralPending: false,
      assessment: null,
      workerReply: null,
      createdAt: '2026-12-09T11:00:00.000Z',
      referredAt: '2026-12-09T11:05:00.000Z',
    },
  ],
};

describe('report-management HTTP (e2e)', () => {
  let app: INestApplication<App>;
  let workerAToken: string;
  let workerBToken: string;
  let farmerToken: string;
  let failUpstream = false;

  beforeAll(async () => {
    const identity: IdentityAdapter = {
      getUser: (userId: string) => {
        if (failUpstream) {
          return Promise.reject(new DependencyUnavailableError());
        }
        if (userId === workerAId) {
          return Promise.resolve({
            id: workerAId,
            role: 'extension_worker',
            woredaIds: [woredaA],
          });
        }
        if (userId === workerBId) {
          return Promise.resolve({
            id: workerBId,
            role: 'extension_worker',
            woredaIds: [woredaB],
          });
        }
        return Promise.resolve({
          id: userId,
          role: 'farmer',
          woredaIds: [woredaA],
        });
      },
    };

    const cropCases: CropCasesAdapter = {
      listCases: (opts) => {
        const woreda = opts.actorId === workerBId ? woredaB : woredaA;
        let items = [...(casesByWoreda[woreda] ?? [])];
        if (opts.status) {
          items = items.filter((c) => c.status === opts.status);
        }
        if (opts.from) {
          const fromMs = Date.parse(opts.from);
          items = items.filter((c) => Date.parse(c.createdAt) >= fromMs);
        }
        if (opts.to) {
          const toMs = Date.parse(opts.to);
          items = items.filter((c) => Date.parse(c.createdAt) < toMs);
        }
        return Promise.resolve({ items, nextCursor: null });
      },
    };

    const moduleRef = await Test.createTestingModule({
      imports: [ReportManagementModule],
    })
      .overrideProvider(IDENTITY_ADAPTER)
      .useValue(identity)
      .overrideProvider(CROP_CASES_ADAPTER)
      .useValue(cropCases)
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    const jwt = new JwtService({});
    const signOpts = {
      privateKey: testJwtKeys.privateKey,
      algorithm: 'RS256' as const,
      issuer: 'adip-auth',
      audience: 'adip-api',
      expiresIn: '1h' as const,
    };
    workerAToken = await jwt.signAsync(
      { sub: workerAId, role: 'extension_worker' },
      signOpts,
    );
    workerBToken = await jwt.signAsync(
      { sub: workerBId, role: 'extension_worker' },
      signOpts,
    );
    farmerToken = await jwt.signAsync(
      { sub: farmerAId, role: 'farmer' },
      signOpts,
    );
  });

  afterEach(() => {
    failUpstream = false;
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('rejects unauthenticated requests (401) and farmer role (403)', async () => {
    await request(app.getHttpServer())
      .get('/v1/worker/reports/cases')
      .expect(401);
    await request(app.getHttpServer())
      .get('/v1/worker/reports/summary')
      .expect(401);
    await request(app.getHttpServer())
      .get('/v1/worker/reports/export')
      .expect(401);

    await request(app.getHttpServer())
      .get('/v1/worker/reports/cases')
      .set('Authorization', `Bearer ${farmerToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/v1/worker/reports/summary')
      .set('Authorization', `Bearer ${farmerToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/v1/worker/reports/export')
      .set('Authorization', `Bearer ${farmerToken}`)
      .expect(403);
  });

  it('returns 400 validation envelope for invalid query parameters', async () => {
    const badRange = await request(app.getHttpServer())
      .get('/v1/worker/reports/summary')
      .query({ from: '2026-12-10T00:00:00Z', to: '2026-12-09T00:00:00Z' })
      .set('Authorization', `Bearer ${workerAToken}`)
      .expect(400);
    expect(badRange.body).toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors: { to: expect.any(Array) as unknown },
    });

    await request(app.getHttpServer())
      .get('/v1/worker/reports/cases')
      .query({ status: 'open' })
      .set('Authorization', `Bearer ${workerAToken}`)
      .expect(400);

    await request(app.getHttpServer())
      .get('/v1/worker/reports/summary')
      .query({ limit: 10 })
      .set('Authorization', `Bearer ${workerAToken}`)
      .expect(400);
  });

  it('returns scoped cases, summary, and matching XLSX export for worker A vs worker B', async () => {
    const casesRes = await request(app.getHttpServer())
      .get('/v1/worker/reports/cases')
      .query({ from: '2026-12-08T21:00:00Z', to: '2026-12-09T21:00:00Z' })
      .set('Authorization', `Bearer ${workerAToken}`)
      .expect(200);
    expect(casesRes.body).toEqual({
      items: [
        {
          caseId: '00000000-0000-4000-8000-000000000021',
          cropName: 'Maize',
          status: 'answered',
          createdAt: '2026-12-09T09:00:00.000Z',
          replySeconds: 3600,
        },
        {
          caseId: '00000000-0000-4000-8000-000000000022',
          cropName: 'Wheat',
          status: 'referred',
          createdAt: '2026-12-09T08:00:00.000Z',
          replySeconds: null,
        },
      ],
      nextCursor: null,
    });

    const summaryRes = await request(app.getHttpServer())
      .get('/v1/worker/reports/summary')
      .query({ from: '2026-12-08T21:00:00Z', to: '2026-12-09T21:00:00Z' })
      .set('Authorization', `Bearer ${workerAToken}`)
      .expect(200);
    expect(summaryRes.body).toEqual({
      pending: 1,
      answered: 1,
      averageReplySeconds: 3600,
    });

    const workerBSummary = await request(app.getHttpServer())
      .get('/v1/worker/reports/summary')
      .query({ from: '2026-12-08T21:00:00Z', to: '2026-12-09T21:00:00Z' })
      .set('Authorization', `Bearer ${workerBToken}`)
      .expect(200);
    expect(workerBSummary.body).toEqual({
      pending: 1,
      answered: 0,
      averageReplySeconds: null,
    });

    const exportRes = await request(app.getHttpServer())
      .get('/v1/worker/reports/export')
      .query({ from: '2026-12-08T21:00:00Z', to: '2026-12-09T21:00:00Z' })
      .set('Authorization', `Bearer ${workerAToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);

    expect(exportRes.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(exportRes.headers['content-disposition']).toMatch(
      /^attachment; filename="FarmWise-cases-\d{4}-\d{2}-\d{2}\.xlsx"$/,
    );
    expect(exportRes.headers['cache-control']).toBe('private, no-store');

    const rawBody: unknown = exportRes.body;
    if (!Buffer.isBuffer(rawBody)) {
      throw new Error('Expected binary XLSX buffer');
    }

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(
      rawBody as unknown as Parameters<typeof wb.xlsx.load>[0],
    );
    const sheet = wb.worksheets[0];
    expect(sheet.rowCount).toBe(3);
    expect(sheet.getRow(2).getCell(1).value).toBe(
      '00000000-0000-4000-8000-000000000021',
    );
    expect(sheet.getRow(3).getCell(1).value).toBe(
      '00000000-0000-4000-8000-000000000022',
    );
  });

  it('returns 503 when an upstream internal dependency is unavailable', async () => {
    failUpstream = true;
    await request(app.getHttpServer())
      .get('/v1/worker/reports/summary')
      .set('Authorization', `Bearer ${workerAToken}`)
      .expect(503);
  });
});
