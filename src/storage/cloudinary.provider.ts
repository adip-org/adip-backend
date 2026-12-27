import { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinary } from 'cloudinary';

export const CLOUDINARY = Symbol('CLOUDINARY');

/** The slice of the Cloudinary SDK the storage service uses (mockable). */
export interface CloudinaryClient {
  uploader: {
    upload_stream: typeof cloudinary.uploader.upload_stream;
    destroy: typeof cloudinary.uploader.destroy;
  };
  utils: {
    api_sign_request: typeof cloudinary.utils.api_sign_request;
  };
  config: typeof cloudinary.config;
}

export const cloudinaryProvider: Provider = {
  provide: CLOUDINARY,
  inject: [ConfigService],
  useFactory: (config: ConfigService): CloudinaryClient | null => {
    const cloudName = config.get<string>('CLOUDINARY_CLOUD_NAME');
    const apiKey = config.get<string>('CLOUDINARY_API_KEY');
    const apiSecret = config.get<string>('CLOUDINARY_API_SECRET');
    if (!cloudName || !apiKey || !apiSecret) {
      return null;
    }
    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    });
    return cloudinary;
  },
};
