import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DependencyUnavailableError,
  NotFoundError,
  ValidationError,
} from '@app/common';
import type { CaseStatus } from '../dto/report.dto';
import { serviceTokenFor } from './service-token';

export const CROP_CASES_ADAPTER = Symbol('CROP_CASES_ADAPTER');

export interface CropReplyItem {
  id: string;
  action: 'advise' | 'request_clearer_photo';
  message: string;
  createdAt: string;
  caseId: string;
}

export interface CropCaseItem {
  id: string;
  cropName: string;
  symptoms: string;
  status: CaseStatus;
  photoId: string | null;
  referralPending: boolean;
  assessment: Record<string, unknown> | null;
  workerReply: CropReplyItem | null;
  createdAt: string;
  referredAt: string | null;
}

export interface CropCasePage {
  items: CropCaseItem[];
  nextCursor: string | null;
}

export interface ListScopedCasesParams {
  actorId: string;
  from?: string;
  to?: string;
  status?: CaseStatus;
  cursor?: string;
  limit?: number;
}

export interface CropCasesAdapter {
  listCases(params: ListScopedCasesParams): Promise<CropCasePage>;
}

/** Reads woreda-scoped case snapshots through crop-reporting's internal API. */
@Injectable()
export class HttpCropCasesAdapter implements CropCasesAdapter {
  constructor(private readonly config: ConfigService) {}

  async listCases(params: ListScopedCasesParams): Promise<CropCasePage> {
    const baseUrl = this.config.get<string>(
      'CROP_URL',
      'http://127.0.0.1:3002/v1',
    );
    const token = serviceTokenFor('report-management', this.config);
    const search = new URLSearchParams({ actorId: params.actorId });
    if (params.from) search.set('from', params.from);
    if (params.to) search.set('to', params.to);
    if (params.status) search.set('status', params.status);
    if (params.cursor) search.set('cursor', params.cursor);
    if (params.limit !== undefined) search.set('limit', String(params.limit));

    let res: Response;
    try {
      res = await fetch(`${baseUrl}/internal/cases?${search.toString()}`, {
        headers: { 'x-service-token': token },
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new DependencyUnavailableError();
    }
    if (res.status === 400) {
      throw new ValidationError({ filter: ['Invalid report filter value.'] });
    }
    if (res.status === 404) throw new NotFoundError();
    if (!res.ok) throw new DependencyUnavailableError();
    return (await res.json()) as CropCasePage;
  }
}
