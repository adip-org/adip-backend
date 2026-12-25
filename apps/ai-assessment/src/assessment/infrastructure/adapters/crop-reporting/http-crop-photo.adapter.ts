import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DependencyUnavailableError, NotFoundError } from '@app/common';
import type {
  CropPhotoPort,
  FetchCropPhotoInput,
} from '../../../application/ports/crop-photo.port';
import type { CropPhotoData } from '../../../domain/assessment.types';

function serviceTokenFor(caller: string, config: ConfigService): string {
  const raw = config.get<string>('INTERNAL_SERVICE_CREDENTIALS', '');
  for (const pair of raw.split(',')) {
    const idx = pair.indexOf(':');
    if (idx > 0 && pair.slice(0, idx).trim() === caller) {
      return pair.slice(idx + 1).trim();
    }
  }
  return '';
}

function normalizeMime(header: string | null): 'image/jpeg' | 'image/png' {
  if (header && header.toLowerCase().includes('image/png')) {
    return 'image/png';
  }
  return 'image/jpeg';
}

/**
 * Infrastructure adapter fetching authorized case photos from crop-reporting's
 * internal HTTP API using ai-assessment's scoped service credential.
 */
@Injectable()
export class HttpCropPhotoAdapter implements CropPhotoPort {
  constructor(private readonly config: ConfigService) {}

  async getAuthorizedPhoto(input: FetchCropPhotoInput): Promise<CropPhotoData> {
    const baseUrl = this.config
      .get<string>('CROP_URL', 'http://127.0.0.1:3002/v1')
      .replace(/\/+$/, '');
    const token = serviceTokenFor('ai-assessment', this.config);
    const url = `${baseUrl}/internal/cases/${encodeURIComponent(input.caseId)}/photos/${encodeURIComponent(input.photoId)}?attemptId=${encodeURIComponent(input.attemptId)}`;

    let res: Response;
    try {
      res = await fetch(url, {
        headers: { 'x-service-token': token },
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new DependencyUnavailableError();
    }

    if (res.status === 404) throw new NotFoundError();
    if (!res.ok) throw new DependencyUnavailableError();

    const arrayBuffer = await res.arrayBuffer();
    return {
      bytes: new Uint8Array(arrayBuffer),
      mimeType: normalizeMime(res.headers.get('content-type')),
    };
  }
}
