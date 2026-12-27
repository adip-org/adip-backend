import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { Writable } from 'stream';
import { CLOUDINARY } from './cloudinary.provider';
import { StorageService } from './storage.service';

function fakeCloudinary() {
  return {
    uploader: {
      upload_stream: jest.fn(
        (_options: unknown, callback: (e: unknown, r: unknown) => void) => {
          const stream = new Writable({
            write(_chunk, _encoding, done) {
              done();
            },
          });
          stream.on('finish', () =>
            callback(undefined, {
              public_id: 'crop-reports/abc',
              secure_url:
                'https://res.cloudinary.com/demo/image/upload/abc.jpg',
              format: 'jpg',
              width: 800,
              height: 600,
              bytes: 12345,
            }),
          );
          return stream;
        },
      ),
      destroy: jest.fn().mockResolvedValue({ result: 'ok' }),
    },
    utils: { api_sign_request: jest.fn().mockReturnValue('signed') },
    config: jest.fn(),
  };
}

async function buildService(client: unknown) {
  const moduleRef = await Test.createTestingModule({
    providers: [
      StorageService,
      { provide: CLOUDINARY, useValue: client },
      {
        provide: ConfigService,
        useValue: {
          getOrThrow: (key: string) => `value-of-${key}`,
        },
      },
    ],
  }).compile();
  return moduleRef.get(StorageService);
}

describe('StorageService', () => {
  it('uploads an image buffer and returns public_id + secure_url', async () => {
    const client = fakeCloudinary();
    const service = await buildService(client);

    const result = await service.uploadImage(Buffer.from('fake-jpeg'), {
      folder: 'crop-reports',
    });

    expect(client.uploader.upload_stream).toHaveBeenCalledWith(
      expect.objectContaining({
        folder: 'crop-reports',
        resource_type: 'image',
      }),
      expect.any(Function),
    );
    expect(result).toEqual({
      publicId: 'crop-reports/abc',
      secureUrl: 'https://res.cloudinary.com/demo/image/upload/abc.jpg',
      format: 'jpg',
      width: 800,
      height: 600,
      bytes: 12345,
    });
  });

  it('deletes an image by public_id', async () => {
    const client = fakeCloudinary();
    const service = await buildService(client);

    await expect(service.deleteImage('crop-reports/abc')).resolves.toBe(true);
    expect(client.uploader.destroy).toHaveBeenCalledWith('crop-reports/abc', {
      resource_type: 'image',
    });
  });

  it('creates signed upload params without exposing the secret', async () => {
    const service = await buildService(fakeCloudinary());

    const params = service.createSignedUploadParams('crop-reports');

    expect(params.signature).toBe('signed');
    expect(params.folder).toBe('crop-reports');
    expect(JSON.stringify(params)).not.toContain('CLOUDINARY_API_SECRET');
  });

  it('fails clearly when Cloudinary is not configured', async () => {
    const service = await buildService(null);

    await expect(service.uploadImage(Buffer.from('x'))).rejects.toThrow(
      /Cloudinary is not configured/,
    );
    await expect(service.deleteImage('x')).rejects.toThrow(
      /Cloudinary is not configured/,
    );
  });
});
