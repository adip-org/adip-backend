import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DependencyUnavailableError, NotFoundError } from '@app/common';
import type { PhotoPayload } from '../domain/assessment.types';

export const CROP_PHOTO_CLIENT = Symbol('CROP_PHOTO_CLIENT');

export interface CropPhotoClient {
  getPhoto(
    caseId: string,
    photoId: string,
    attemptId: string,
  ): Promise<PhotoPayload>;
}

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png']);
const PHOTO_TIMEOUT_MS = 5000;

@Injectable()
export class HttpCropPhotoClient implements CropPhotoClient {
  constructor(private readonly config: ConfigService) {}

  async getPhoto(
    caseId: string,
    photoId: string,
    attemptId: string,
  ): Promise<PhotoPayload> {
    const baseUrl = this.config
      .get<string>('CROP_URL', 'http://127.0.0.1:3002/v1')
      .replace(/\/+$/, '');
    const token = serviceTokenFor('ai-assessment', this.config);
    if (!token) {
      throw new DependencyUnavailableError();
    }

    const url = `${baseUrl}/internal/cases/${encodeURIComponent(caseId)}/photos/${encodeURIComponent(photoId)}?attemptId=${encodeURIComponent(attemptId)}`;
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { 'x-service-token': token },
        signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS),
      });
    } catch {
      throw new DependencyUnavailableError();
    }

    if (res.status === 404) throw new NotFoundError();
    if (!res.ok) throw new DependencyUnavailableError();

    const contentType = (res.headers.get('content-type') ?? '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (!ALLOWED_MIMES.has(contentType)) {
      throw new DependencyUnavailableError();
    }

    let arrayBuffer: ArrayBuffer;
    try {
      arrayBuffer = await res.arrayBuffer();
    } catch {
      throw new DependencyUnavailableError();
    }
    if (arrayBuffer.byteLength === 0) {
      throw new DependencyUnavailableError();
    }

    return {
      buffer: Buffer.from(arrayBuffer),
      mime: contentType as 'image/jpeg' | 'image/png',
    };
  }
}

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
