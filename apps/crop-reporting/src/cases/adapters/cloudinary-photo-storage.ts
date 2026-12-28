import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinary, type UploadApiResponse } from 'cloudinary';
import { DependencyUnavailableError, NotFoundError } from '@app/common';
import {
  MAX_PHOTO_EDGE_PX,
  type PhotoStorage,
  type StoredPhoto,
} from '../photo-storage';

/** Injection token for the Cloudinary SDK slice (mocked in unit tests). */
export const CLOUDINARY_CLIENT = Symbol('CLOUDINARY_CLIENT');

/** The slice of the Cloudinary SDK this adapter uses. */
export interface CloudinaryClient {
  uploader: {
    upload_stream: typeof cloudinary.uploader.upload_stream;
    destroy: typeof cloudinary.uploader.destroy;
  };
  config: typeof cloudinary.config;
}

/**
 * Cloudinary-backed crop-photo storage (app-local adapter; libs/common is
 * untouched). Replaces the old local-disk `PHOTO_STORAGE_DIR` writes.
 *
 * Uploads use the deterministic public_id `adip/cases/{caseId}/{photoId}`
 * with an incoming transformation, so the stored asset is a JPEG of at
 * most 1600px on its longest edge whatever the phone sent (JPEG/PNG/WebP/
 * HEIC up to 15 MiB). Reads proxy the bytes server-side from `secure_url`;
 * the URL itself is never exposed in a DTO, so the existing authorized
 * GET photo endpoints (farmer/worker and internal ai/expert) are unchanged.
 *
 * Credentials come from CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY /
 * CLOUDINARY_API_SECRET. They are not required at boot (the rest of the
 * service still runs); photo upload/delete fail with 503 until all three
 * are set. Never log the credentials or vendor responses.
 */
@Injectable()
export class CloudinaryPhotoStorage implements PhotoStorage {
  private readonly client: CloudinaryClient | null;
  private readonly missing: string[];

  constructor(
    config: ConfigService,
    @Optional()
    @Inject(CLOUDINARY_CLIENT)
    injectedClient?: CloudinaryClient,
  ) {
    if (injectedClient) {
      this.client = injectedClient;
      this.missing = [];
      return;
    }
    const values: Record<string, string | undefined> = {
      CLOUDINARY_CLOUD_NAME: config.get<string>('CLOUDINARY_CLOUD_NAME'),
      CLOUDINARY_API_KEY: config.get<string>('CLOUDINARY_API_KEY'),
      CLOUDINARY_API_SECRET: config.get<string>('CLOUDINARY_API_SECRET'),
    };
    this.missing = Object.entries(values)
      .filter(([, value]) => !value?.trim())
      .map(([key]) => key);
    if (this.missing.length) {
      this.client = null;
      return;
    }
    cloudinary.config({
      cloud_name: values.CLOUDINARY_CLOUD_NAME,
      api_key: values.CLOUDINARY_API_KEY,
      api_secret: values.CLOUDINARY_API_SECRET,
      secure: true,
    });
    this.client = cloudinary;
  }

  private requireClient(): CloudinaryClient {
    if (!this.client) {
      throw new DependencyUnavailableError(
        `Photo storage is not configured: set ${this.missing.join(', ')}.`,
      );
    }
    return this.client;
  }

  async upload(publicId: string, buffer: Buffer): Promise<StoredPhoto> {
    const client = this.requireClient();
    let result: UploadApiResponse;
    try {
      result = await new Promise<UploadApiResponse>((resolve, reject) => {
        const stream = client.uploader.upload_stream(
          {
            public_id: publicId,
            resource_type: 'image',
            overwrite: false,
            // Incoming transformation: stored asset is JPEG, <=1600px edge.
            format: 'jpg',
            transformation: [
              {
                width: MAX_PHOTO_EDGE_PX,
                height: MAX_PHOTO_EDGE_PX,
                crop: 'limit',
              },
            ],
          },
          (error, uploaded) => {
            if (error || !uploaded) {
              reject(
                error instanceof Error
                  ? error
                  : new Error('Cloudinary upload failed without a result'),
              );
              return;
            }
            resolve(uploaded);
          },
        );
        stream.end(buffer);
      });
    } catch {
      // Do not leak vendor error details to clients or logs.
      throw new DependencyUnavailableError(
        'Photo storage is unavailable. Try again.',
      );
    }
    if (
      !result.public_id ||
      !result.secure_url ||
      !result.bytes ||
      !result.width ||
      !result.height
    ) {
      throw new DependencyUnavailableError(
        'Photo storage is unavailable. Try again.',
      );
    }
    return {
      publicId: result.public_id,
      secureUrl: result.secure_url,
      mime: 'image/jpeg',
      bytes: result.bytes,
      width: result.width,
      height: result.height,
    };
  }

  async delete(publicId: string): Promise<void> {
    const client = this.requireClient();
    try {
      await client.uploader.destroy(publicId, { resource_type: 'image' });
    } catch {
      throw new DependencyUnavailableError(
        'Photo storage is unavailable. Try again.',
      );
    }
  }

  async download(secureUrl: string): Promise<Buffer> {
    let url: URL;
    try {
      url = new URL(secureUrl);
    } catch {
      throw new NotFoundError();
    }
    // Only ever proxy our own Cloudinary delivery URLs (no SSRF via DB rows).
    if (url.protocol !== 'https:' || url.hostname !== 'res.cloudinary.com') {
      throw new NotFoundError();
    }
    let res: Response;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    } catch {
      throw new DependencyUnavailableError(
        'Photo storage is unavailable. Try again.',
      );
    }
    if (res.status === 404) throw new NotFoundError();
    if (!res.ok) {
      throw new DependencyUnavailableError(
        'Photo storage is unavailable. Try again.',
      );
    }
    return Buffer.from(await res.arrayBuffer());
  }
}
