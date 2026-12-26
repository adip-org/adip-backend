import {
  DependencyUnavailableError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '@app/common';
import ExcelJS from 'exceljs';
import type {
  CropCaseItem,
  CropCasesAdapter,
} from './adapters/crop-cases.adapter';
import type { IdentityAdapter } from './adapters/identity.adapter';
import { MAX_REPORT_ROWS, ReportsService } from './reports.service';
import { sanitizeExcelCell } from './excel-export';

const workerUser = {
  id: '00000000-0000-4000-8000-000000000003',
  role: 'extension_worker' as const,
};
const woredaA = '00000000-0000-4000-8000-000000000011';

function makeCase(overrides: Partial<CropCaseItem> = {}): CropCaseItem {
  return {
    id: '00000000-0000-4000-8000-000000000021',
    cropName: 'Maize',
    symptoms: 'Leaf spots',
    status: 'referred',
    photoId: '00000000-0000-4000-8000-000000000051',
    referralPending: false,
    assessment: null,
    workerReply: null,
    createdAt: '2026-12-09T09:00:00.000Z',
    referredAt: '2026-12-09T09:05:00.000Z',
    ...overrides,
  };
}

function makeDeps(opts?: {
  woredaIds?: string[];
  role?: 'farmer' | 'extension_worker';
  pages?: Array<{ items: CropCaseItem[]; nextCursor: string | null }>;
}) {
  const getUser = jest.fn().mockResolvedValue({
    id: workerUser.id,
    role: opts?.role ?? 'extension_worker',
    woredaIds: opts?.woredaIds ?? [woredaA],
  });
  const identity: IdentityAdapter = { getUser };

  const pages = opts?.pages ?? [{ items: [], nextCursor: null }];
  let callIdx = 0;
  const listCases = jest.fn().mockImplementation(() => {
    const page = pages[Math.min(callIdx, pages.length - 1)];
    callIdx += 1;
    return Promise.resolve(page);
  });
  const cropCases: CropCasesAdapter = { listCases };

  return {
    service: new ReportsService(identity, cropCases),
    getUser,
    listCases,
  };
}

describe('sanitizeExcelCell', () => {
  it('neutralizes formula prefixes to prevent spreadsheet injection', () => {
    expect(sanitizeExcelCell('=CMD()')).toBe("'=CMD()");
    expect(sanitizeExcelCell('+1+1')).toBe("'+1+1");
    expect(sanitizeExcelCell('-2+3')).toBe("'-2+3");
    expect(sanitizeExcelCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(sanitizeExcelCell('  =1+1')).toBe("'  =1+1");
    expect(sanitizeExcelCell('\t=1+1')).toBe("'\t=1+1");
    expect(sanitizeExcelCell('Maize')).toBe('Maize');
  });
});

describe('ReportsService', () => {
  it('verifies worker identity and returns scoped ReportRows with replySeconds', async () => {
    const answered = makeCase({
      id: '00000000-0000-4000-8000-000000000021',
      cropName: 'Maize',
      status: 'answered',
      createdAt: '2026-12-09T09:00:00.000Z',
      referredAt: '2026-12-09T09:05:00.000Z',
      workerReply: {
        id: '00000000-0000-4000-8000-000000000061',
        action: 'advise',
        message: 'Check lower leaves.',
        createdAt: '2026-12-09T10:05:00.000Z',
        caseId: '00000000-0000-4000-8000-000000000021',
      },
    });
    const referred = makeCase({
      id: '00000000-0000-4000-8000-000000000022',
      cropName: 'Tomato',
      status: 'referred',
    });

    const { service, getUser, listCases } = makeDeps({
      pages: [{ items: [answered, referred], nextCursor: 'cursor-2' }],
    });

    const res = await service.listCases(workerUser, {
      from: '2026-12-08T21:00:00Z',
      to: '2026-12-09T21:00:00Z',
      limit: 20,
    });

    expect(getUser).toHaveBeenCalledWith(workerUser.id);
    expect(listCases).toHaveBeenCalledWith({
      actorId: workerUser.id,
      from: '2026-12-08T21:00:00Z',
      to: '2026-12-09T21:00:00Z',
      status: undefined,
      cursor: undefined,
      limit: 20,
    });
    expect(res).toEqual({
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
          cropName: 'Tomato',
          status: 'referred',
          createdAt: '2026-12-09T09:00:00.000Z',
          replySeconds: null,
        },
      ],
      nextCursor: 'cursor-2',
    });
  });

  it('fails closed when identity is missing, non-worker, or auth is unavailable', async () => {
    const nonWorker = makeDeps({ role: 'farmer' });
    await expect(nonWorker.service.listCases(workerUser, {})).rejects.toThrow(
      ForbiddenError,
    );
    expect(nonWorker.listCases).not.toHaveBeenCalled();

    const missing = makeDeps();
    missing.getUser.mockRejectedValueOnce(new NotFoundError());
    await expect(missing.service.getSummary(workerUser, {})).rejects.toThrow(
      NotFoundError,
    );

    const down = makeDeps();
    down.getUser.mockRejectedValueOnce(new DependencyUnavailableError());
    await expect(down.service.exportExcel(workerUser, {})).rejects.toThrow(
      DependencyUnavailableError,
    );
  });

  it('returns empty data when worker has no currently assigned woredas', async () => {
    const { service, listCases } = makeDeps({ woredaIds: [] });

    await expect(service.listCases(workerUser, {})).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
    await expect(service.getSummary(workerUser, {})).resolves.toEqual({
      pending: 0,
      answered: 0,
      averageReplySeconds: null,
    });
    expect(listCases).not.toHaveBeenCalled();
  });

  it('rejects an invalid date range where from >= to', async () => {
    const { service, listCases } = makeDeps();

    await expect(
      service.listCases(workerUser, {
        from: '2026-12-10T00:00:00Z',
        to: '2026-12-09T00:00:00Z',
      }),
    ).rejects.toThrow(ValidationError);

    await expect(
      service.getSummary(workerUser, {
        from: '2026-12-09T00:00:00Z',
        to: '2026-12-09T00:00:00Z',
      }),
    ).rejects.toThrow(ValidationError);

    expect(listCases).not.toHaveBeenCalled();
  });

  it('aggregates summary across multiple pages and returns null average when none answered', async () => {
    const page1 = {
      items: [
        makeCase({
          id: '00000000-0000-4000-8000-000000000021',
          status: 'answered',
          referredAt: '2026-12-09T09:05:00.000Z',
          workerReply: {
            id: '00000000-0000-4000-8000-000000000061',
            action: 'advise',
            message: 'Inspect field.',
            createdAt: '2026-12-09T10:05:00.000Z',
            caseId: '00000000-0000-4000-8000-000000000021',
          },
        }),
        makeCase({
          id: '00000000-0000-4000-8000-000000000022',
          cropName: 'Tomato',
          status: 'assessed',
          referredAt: null,
        }),
      ],
      nextCursor: 'page-2',
    };
    const page2 = {
      items: [
        makeCase({
          id: '00000000-0000-4000-8000-000000000023',
          cropName: 'Wheat',
          status: 'answered',
          referredAt: '2026-12-09T07:30:00.000Z',
          workerReply: {
            id: '00000000-0000-4000-8000-000000000063',
            action: 'request_clearer_photo',
            message: 'Retake closer to leaves.',
            createdAt: '2026-12-09T09:30:00.000Z',
            caseId: '00000000-0000-4000-8000-000000000023',
          },
        }),
        makeCase({
          id: '00000000-0000-4000-8000-000000000024',
          status: 'referred',
        }),
      ],
      nextCursor: null,
    };

    const multi = makeDeps({ pages: [page1, page2] });
    const summary = await multi.service.getSummary(workerUser, {});
    expect(summary).toEqual({
      pending: 1,
      answered: 2,
      averageReplySeconds: 5400,
    });
    expect(multi.listCases).toHaveBeenCalledTimes(2);
    expect(multi.listCases).toHaveBeenNthCalledWith(1, {
      actorId: workerUser.id,
      from: undefined,
      to: undefined,
      status: undefined,
      cursor: undefined,
      limit: 100,
    });
    expect(multi.listCases).toHaveBeenNthCalledWith(2, {
      actorId: workerUser.id,
      from: undefined,
      to: undefined,
      status: undefined,
      cursor: 'page-2',
      limit: 100,
    });

    const empty = makeDeps({ pages: [{ items: [], nextCursor: null }] });
    await expect(empty.service.getSummary(workerUser, {})).resolves.toEqual({
      pending: 0,
      answered: 0,
      averageReplySeconds: null,
    });
  });

  it('exports all filtered rows to ExcelJS with sanitized cells and no phone/photo/symptoms', async () => {
    const c1 = makeCase({
      id: '00000000-0000-4000-8000-000000000021',
      cropName: '=HYPERLINK("http://evil.example","Maize")',
      symptoms: 'Secret farmer symptom +251900000001',
      status: 'answered',
      referredAt: '2026-12-09T09:05:00.000Z',
      workerReply: {
        id: '00000000-0000-4000-8000-000000000061',
        action: 'advise',
        message: 'Check leaves.',
        createdAt: '2026-12-09T10:05:00.000Z',
        caseId: '00000000-0000-4000-8000-000000000021',
      },
    });
    const c2 = makeCase({
      id: '00000000-0000-4000-8000-000000000022',
      cropName: 'Tomato',
      status: 'referred',
    });

    const { service } = makeDeps({
      pages: [
        { items: [c1], nextCursor: 'c2' },
        { items: [c2], nextCursor: null },
      ],
    });

    const exported = await service.exportExcel(workerUser, {
      from: '2026-12-08T21:00:00Z',
      to: '2026-12-09T21:00:00Z',
    });

    expect(exported.filename).toMatch(
      /^FarmWise-cases-\d{4}-\d{2}-\d{2}\.xlsx$/,
    );

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(exported.buffer as unknown as ArrayBuffer);
    const sheet = wb.worksheets[0];
    expect(sheet.getRow(1).values).toEqual([
      undefined,
      'Case ID',
      'Crop',
      'Status',
      'Created At (UTC)',
      'Reply Duration (s)',
    ]);
    expect(sheet.getRow(2).values).toEqual([
      undefined,
      '00000000-0000-4000-8000-000000000021',
      '\'=HYPERLINK("http://evil.example","Maize")',
      'answered',
      '2026-12-09T09:00:00.000Z',
      3600,
    ]);
    expect(sheet.getRow(3).values).toEqual([
      undefined,
      '00000000-0000-4000-8000-000000000022',
      'Tomato',
      'referred',
      '2026-12-09T09:00:00.000Z',
    ]);
    expect(exported.buffer.toString('utf8')).not.toContain('+251900000001');
  });

  it('rejects export when matching cases exceed MAX_REPORT_ROWS', async () => {
    const chunk = Array.from({ length: 100 }, (_, i) =>
      makeCase({
        id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      }),
    );
    let page = 0;
    const { service, listCases } = makeDeps();
    listCases.mockImplementation(() => {
      page += 1;
      return Promise.resolve({
        items: chunk,
        nextCursor: page * 100 <= MAX_REPORT_ROWS ? `p-${page}` : null,
      });
    });

    await expect(service.exportExcel(workerUser, {})).rejects.toThrow(
      ValidationError,
    );
  });
});
