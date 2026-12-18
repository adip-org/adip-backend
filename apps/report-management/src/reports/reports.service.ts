import { Inject, Injectable } from '@nestjs/common';
import { AuthUser, ForbiddenError, ValidationError } from '@app/common';
import {
  CROP_CASES_ADAPTER,
  type CropCaseItem,
  type CropCasesAdapter,
} from './adapters/crop-cases.adapter';
import {
  IDENTITY_ADAPTER,
  type IdentityAdapter,
} from './adapters/identity.adapter';
import type {
  ReportCasesQueryDto,
  ReportFilterQueryDto,
  ReportRowDto,
  ReportRowPageDto,
  SummaryDto,
} from './dto/report.dto';
import { buildReportFilename, buildReportWorkbookBuffer } from './excel-export';

export const MAX_REPORT_ROWS = 5000;
const INTERNAL_PAGE_SIZE = 100;

export interface ExportResult {
  buffer: Buffer;
  filename: string;
}

/** Computes elapsed seconds from referral creation to worker reply, or null if unavailable. */
export function computeReplySeconds(cropCase: CropCaseItem): number | null {
  if (
    cropCase.status !== 'answered' ||
    !cropCase.referredAt ||
    !cropCase.workerReply?.createdAt
  ) {
    return null;
  }
  const referredMs = Date.parse(cropCase.referredAt);
  const repliedMs = Date.parse(cropCase.workerReply.createdAt);
  if (!Number.isFinite(referredMs) || !Number.isFinite(repliedMs)) {
    return null;
  }
  return Math.max(0, Math.round((repliedMs - referredMs) / 1000));
}

function toReportRow(cropCase: CropCaseItem): ReportRowDto {
  return {
    caseId: cropCase.id,
    cropName: cropCase.cropName,
    status: cropCase.status,
    createdAt: cropCase.createdAt,
    replySeconds: computeReplySeconds(cropCase),
  };
}

/** Stateless aggregation and Excel export over authorized worker case snapshots. */
@Injectable()
export class ReportsService {
  constructor(
    @Inject(IDENTITY_ADAPTER) private readonly identity: IdentityAdapter,
    @Inject(CROP_CASES_ADAPTER) private readonly cropCases: CropCasesAdapter,
  ) {}

  async listCases(
    user: AuthUser,
    query: ReportCasesQueryDto,
  ): Promise<ReportRowPageDto> {
    this.assertValidRange(query.from, query.to);
    const woredaIds = await this.verifyWorkerWoredas(user.id);
    if (woredaIds.length === 0) {
      return { items: [], nextCursor: null };
    }

    const page = await this.cropCases.listCases({
      actorId: user.id,
      from: query.from,
      to: query.to,
      status: query.status,
      cursor: query.cursor,
      limit: query.limit ?? 20,
    });
    return {
      items: page.items.map(toReportRow),
      nextCursor: page.nextCursor,
    };
  }

  async getSummary(
    user: AuthUser,
    query: ReportFilterQueryDto,
  ): Promise<SummaryDto> {
    this.assertValidRange(query.from, query.to);
    const woredaIds = await this.verifyWorkerWoredas(user.id);
    if (woredaIds.length === 0) {
      return { pending: 0, answered: 0, averageReplySeconds: null };
    }

    const allCases = await this.collectAllFilteredCases(user.id, query);
    let pending = 0;
    let answered = 0;
    let replySecondsSum = 0;
    let replySecondsCount = 0;

    for (const cropCase of allCases) {
      if (cropCase.status === 'referred') pending += 1;
      if (cropCase.status === 'answered') {
        answered += 1;
        const seconds = computeReplySeconds(cropCase);
        if (seconds !== null) {
          replySecondsSum += seconds;
          replySecondsCount += 1;
        }
      }
    }

    return {
      pending,
      answered,
      averageReplySeconds:
        replySecondsCount > 0
          ? Math.round(replySecondsSum / replySecondsCount)
          : null,
    };
  }

  async exportExcel(
    user: AuthUser,
    query: ReportFilterQueryDto,
  ): Promise<ExportResult> {
    this.assertValidRange(query.from, query.to);
    const woredaIds = await this.verifyWorkerWoredas(user.id);
    const cases =
      woredaIds.length === 0
        ? []
        : await this.collectAllFilteredCases(user.id, query);

    const rows = cases.map(toReportRow);
    const buffer = await buildReportWorkbookBuffer(rows);
    return {
      buffer,
      filename: buildReportFilename(),
    };
  }

  private assertValidRange(from?: string, to?: string): void {
    if (!from || !to) return;
    const fromMs = Date.parse(from);
    const toMs = Date.parse(to);
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs >= toMs) {
      throw new ValidationError({
        to: ['End time must be after start time.'],
      });
    }
  }

  private async verifyWorkerWoredas(userId: string): Promise<string[]> {
    const info = await this.identity.getUser(userId);
    if (info.role !== 'extension_worker') {
      throw new ForbiddenError();
    }
    return info.woredaIds;
  }

  private async collectAllFilteredCases(
    actorId: string,
    query: ReportFilterQueryDto,
  ): Promise<CropCaseItem[]> {
    const collected: CropCaseItem[] = [];
    const seenCursors = new Set<string>();
    let cursor: string | undefined;

    while (true) {
      const page = await this.cropCases.listCases({
        actorId,
        from: query.from,
        to: query.to,
        status: query.status,
        cursor,
        limit: INTERNAL_PAGE_SIZE,
      });

      collected.push(...page.items);
      if (collected.length > MAX_REPORT_ROWS) {
        throw new ValidationError({
          limit: [
            `Export exceeds ${MAX_REPORT_ROWS} matching cases. Narrow the date or status filters.`,
          ],
        });
      }

      if (
        !page.nextCursor ||
        page.items.length === 0 ||
        seenCursors.has(page.nextCursor)
      ) {
        break;
      }
      seenCursors.add(page.nextCursor);
      cursor = page.nextCursor;
    }

    return collected;
  }
}
