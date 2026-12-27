import {
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { UploadApiResponse } from 'cloudinary';
import { CLOUDINARY, type CloudinaryClient } from './cloudinary.provider';

export interface UploadImageOptions {
  /** Cloudinary folder, e.g. 'crop-reports'. */
  folder?: string;
  /** Optional explicit public_id (without folder prefix). */
  publicId?: string;
}

export interface UploadedImage {
  publicId: string;
  secureUrl: string;
  format?: string;
  width?: number;
  height?: number;
  bytes?: number;
}

export interface SignedUploadParams {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  folder?: string;
  signature: string;
}

@Injectable()
export class StorageService {
  constructor(
    @Inject(CLOUDINARY) private readonly cloudinary: CloudinaryClient | null,
    private readonly config: ConfigService,
  ) {}

  private client(): CloudinaryClient {
    if (!this.cloudinary) {
      throw new ServiceUnavailableException(
        'Cloudinary is not configured: set CLOUDINARY_CLOUD_NAME, ' +
          'CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET',
      );
    }
    return this.cloudinary;
  }

  /** Uploads an image buffer (e.g. a crop photo) to Cloudinary. */
  async uploadImage(
    buffer: Buffer,
    options: UploadImageOptions = {},
  ): Promise<UploadedImage> {
    const client = this.client();
    return new Promise((resolve, reject) => {
      const stream = client.uploader.upload_stream(
        {
          folder: options.folder,
          public_id: options.publicId,
          resource_type: 'image',
        },
        (error, result?: UploadApiResponse) => {
          if (error || !result) {
            reject(
              error instanceof Error
                ? error
                : new Error('Cloudinary upload failed without a result'),
            );
            return;
          }
          resolve({
            publicId: result.public_id,
            secureUrl: result.secure_url,
            format: result.format,
            width: result.width,
            height: result.height,
            bytes: result.bytes,
          });
        },
      );
      stream.end(buffer);
    });
  }

  /** Deletes an image by public_id. Returns true if it was deleted. */
  async deleteImage(publicId: string): Promise<boolean> {
    const result = (await this.client().uploader.destroy(publicId, {
      resource_type: 'image',
    })) as { result?: string };
    return result.result === 'ok';
  }

  /**
   * Parameters for a signed direct-to-Cloudinary upload from the mobile app,
   * so large crop photos do not have to pass through this API.
   */
  createSignedUploadParams(folder?: string): SignedUploadParams {
    const client = this.client();
    const timestamp = Math.round(Date.now() / 1000);
    const params: Record<string, string | number> = { timestamp };
    if (folder) {
      params.folder = folder;
    }
    const signature = client.utils.api_sign_request(
      params,
      this.config.getOrThrow<string>('CLOUDINARY_API_SECRET'),
    );
    return {
      cloudName: this.config.getOrThrow<string>('CLOUDINARY_CLOUD_NAME'),
      apiKey: this.config.getOrThrow<string>('CLOUDINARY_API_KEY'),
      timestamp,
      folder,
      signature,
    };
  }
}
