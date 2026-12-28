import { ConfigService } from '@nestjs/config';
import { Writable } from 'node:stream';
import { DependencyUnavailableError, NotFoundError } from '@app/common';
import {
  CloudinaryPhotoStorage,
  type CloudinaryClient,
} from './cloudinary-photo-storage';

function fakeCloudinary() {
  return {
    uploader: {
      upload_stream: jest.fn(
        (
          options: { public_id: string },
          callback: (e: unknown, r: unknown) => void,
        ) => {
          const stream = new Writable({
            write(_chunk, _encoding, done) {
              done();
            },
          });
          stream.on('finish', () =>
            callback(undefined, {
              public_id: options.public_id,
              secure_url: `https://res.cloudinary.com/demo/image/upload/${options.public_id}.jpg`,
              format: 'jpg',
              width: 1600,
              height: 1200,
              bytes: 234567,
            }),
          );
          return stream;
        },
      ),
      destroy: jest.fn().mockResolvedValue({ result: 'ok' }),
    },
    config: jest.fn(),
  };
}

function buildStorage(client: unknown) {
  return new CloudinaryPhotoStorage(
    new ConfigService({}),
    client as CloudinaryClient,
  );
}

describe('CloudinaryPhotoStorage', () => {
  it('uploads with deterministic public_id and a <=1600px JPEG transform', async () => {
    const client = fakeCloudinary();
    const storage = buildStorage(client);
    const publicId = 'adip/cases/case-1/photo-1';

    const stored = await storage.upload(publicId, Buffer.from('fake-heic'));

    expect(client.uploader.upload_stream).toHaveBeenCalledWith(
      expect.objectContaining({
        public_id: publicId,
        resource_type: 'image',
        overwrite: false,
        format: 'jpg',
        transformation: [{ width: 1600, height: 1600, crop: 'limit' }],
      }),
      expect.any(Function),
    );
    expect(stored).toEqual({
      publicId,
      secureUrl:
        'https://res.cloudinary.com/demo/image/upload/adip/cases/case-1/photo-1.jpg',
      mime: 'image/jpeg',
      bytes: 234567,
      width: 1600,
      height: 1200,
    });
  });

  it('deletes by public_id', async () => {
    const client = fakeCloudinary();
    const storage = buildStorage(client);

    await storage.delete('adip/cases/case-1/photo-1');

    expect(client.uploader.destroy).toHaveBeenCalledWith(
      'adip/cases/case-1/photo-1',
      { resource_type: 'image' },
    );
  });

  it('fails with 503 naming the missing vars when not configured', async () => {
    const storage = new CloudinaryPhotoStorage(
      new ConfigService({ CLOUDINARY_CLOUD_NAME: 'demo' }),
    );

    await expect(
      storage.upload('adip/cases/c/p', Buffer.from('x')),
    ).rejects.toThrow(DependencyUnavailableError);
    await expect(
      storage.upload('adip/cases/c/p', Buffer.from('x')),
    ).rejects.toThrow(/CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET/);
    await expect(storage.delete('adip/cases/c/p')).rejects.toThrow(
      DependencyUnavailableError,
    );
  });

  it('maps vendor upload failures to 503 without leaking details', async () => {
    const client = fakeCloudinary();
    client.uploader.upload_stream.mockImplementation(
      (_options: unknown, callback: (e: unknown, r: unknown) => void) => {
        const stream = new Writable({
          write(_chunk, _encoding, done) {
            done();
          },
        });
        stream.on('finish', () =>
          callback(new Error('vendor secret detail'), undefined),
        );
        return stream;
      },
    );
    const storage = buildStorage(client);

    await expect(
      storage.upload('adip/cases/c/p', Buffer.from('x')),
    ).rejects.toThrow('Photo storage is unavailable. Try again.');
  });

  it('downloads bytes only from Cloudinary delivery URLs', async () => {
    const storage = buildStorage(fakeCloudinary());
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      arrayBuffer: () => Promise.resolve(new Uint8Array([1, 2, 3]).buffer),
    });
    const originalFetch = global.fetch;
    global.fetch = fetchMock;
    try {
      const buffer = await storage.download(
        'https://res.cloudinary.com/demo/image/upload/adip/cases/c/p.jpg',
      );
      expect(buffer).toEqual(Buffer.from([1, 2, 3]));
      await expect(
        storage.download('https://example.com/evil.jpg'),
      ).rejects.toThrow(NotFoundError);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      global.fetch = originalFetch;
    }
  });
});
