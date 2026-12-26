import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DependencyUnavailableError, NotFoundError } from '@app/common';
import { CaseViewDto } from '../dto/worker.dto';
import { serviceTokenFor } from './service-token';

export const CROP_CASE_ADAPTER = Symbol('CROP_CASE_ADAPTER');

export interface CropCaseAdapter {
  getCase(caseId: string, actorId: string): Promise<CaseViewDto>;
  getPhoto(caseId: string, photoId: string, actorId: string): Promise<void>;
}

@Injectable()
export class HttpCropCaseAdapter implements CropCaseAdapter {
  constructor(private readonly config: ConfigService) {}

  async getCase(caseId: string, actorId: string): Promise<CaseViewDto> {
    const baseUrl = this.config.get<string>(
      'CROP_URL',
      'http://127.0.0.1:3002/v1',
    );
    const token = serviceTokenFor('expert-review', this.config);
    let res: Response;
    try {
      res = await fetch(
        `${baseUrl}/internal/cases/${caseId}?actorId=${encodeURIComponent(actorId)}`,
        {
          headers: { 'x-service-token': token },
          signal: AbortSignal.timeout(5000),
        },
      );
    } catch {
      throw new DependencyUnavailableError();
    }
    if (res.status === 404) throw new NotFoundError();
    if (!res.ok) throw new DependencyUnavailableError();
    return (await res.json()) as CaseViewDto;
  }

  async getPhoto(
    caseId: string,
    photoId: string,
    actorId: string,
  ): Promise<void> {
    const baseUrl = this.config.get<string>(
      'CROP_URL',
      'http://127.0.0.1:3002/v1',
    );
    const token = serviceTokenFor('expert-review', this.config);
    let res: Response;
    try {
      res = await fetch(
        `${baseUrl}/internal/cases/${caseId}/photos/${photoId}?actorId=${encodeURIComponent(actorId)}`,
        {
          headers: { 'x-service-token': token },
          signal: AbortSignal.timeout(5000),
        },
      );
    } catch {
      throw new DependencyUnavailableError();
    }
    if (res.status === 404) throw new NotFoundError();
    if (!res.ok) throw new DependencyUnavailableError();
    await res.arrayBuffer();
  }
}
