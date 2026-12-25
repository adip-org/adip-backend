import { HttpStatus } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError, NotFoundError } from '@app/common';

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MiB
export const MAX_PHOTO_EDGE_PX = 1600;

export interface ValidatedPhoto {
  mime: 'image/jpeg' | 'image/png';
  bytes: number;
  width: number;
  height: number;
  sha256: string;
}

function parsePngDimensions(buf: Buffer): { width: number; height: number } {
  // PNG IHDR starts at byte 8 (4-byte length, 4-byte 'IHDR', 4-byte width, 4-byte height).
  if (buf.length < 24 || buf.toString('ascii', 12, 16) !== 'IHDR') {
    throw new AppError(
      HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      'UNSUPPORTED_MEDIA',
      'Choose a valid JPEG or PNG photo.',
    );
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function parseJpegDimensions(buf: Buffer): { width: number; height: number } {
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1];
    offset += 2;
    // Standalone markers without length
    if (
      marker === 0xd8 ||
      marker === 0xd9 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      continue;
    }
    if (offset + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buf.length) break;
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    ) {
      if (offset + 7 <= buf.length) {
        return {
          height: buf.readUInt16BE(offset + 3),
          width: buf.readUInt16BE(offset + 5),
        };
      }
      break;
    }
    offset += segLen;
  }
  throw new AppError(
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    'UNSUPPORTED_MEDIA',
    'Choose a valid JPEG or PNG photo.',
  );
}

export function validatePhotoBuffer(buf: Buffer): ValidatedPhoto {
  if (!buf.length) {
    throw new AppError(
      HttpStatus.BAD_REQUEST,
      'VALIDATION_ERROR',
      'Photo is required.',
    );
  }
  if (buf.length > MAX_PHOTO_BYTES) {
    throw new AppError(
      HttpStatus.PAYLOAD_TOO_LARGE,
      'PAYLOAD_TOO_LARGE',
      'Photo exceeds 5 MiB limit.',
    );
  }

  let mime: 'image/jpeg' | 'image/png';
  let dims: { width: number; height: number };

  if (
    buf.length >= 3 &&
    buf[0] === 0xff &&
    buf[1] === 0xd8 &&
    buf[2] === 0xff
  ) {
    mime = 'image/jpeg';
    dims = parseJpegDimensions(buf);
  } else if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    mime = 'image/png';
    dims = parsePngDimensions(buf);
  } else {
    throw new AppError(
      HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      'UNSUPPORTED_MEDIA',
      'Choose a valid JPEG or PNG photo.',
    );
  }

  if (
    dims.width <= 0 ||
    dims.height <= 0 ||
    dims.width > MAX_PHOTO_EDGE_PX ||
    dims.height > MAX_PHOTO_EDGE_PX
  ) {
    throw new AppError(
      HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      'UNSUPPORTED_MEDIA',
      'Photo dimensions must be within 1600px.',
    );
  }

  const sha256 = createHash('sha256').update(buf).digest('hex');
  return {
    mime,
    bytes: buf.length,
    width: dims.width,
    height: dims.height,
    sha256,
  };
}

export async function writePhotoAtomic(
  storageDir: string,
  storageKey: string,
  buf: Buffer,
): Promise<void> {
  await mkdir(storageDir, { recursive: true });
  const target = join(storageDir, storageKey);
  const tmp = `${target}.tmp-${Date.now()}`;
  await writeFile(tmp, buf);
  await rename(tmp, target);
}

export async function readPhotoFile(
  storageDir: string,
  storageKey: string,
): Promise<Buffer> {
  try {
    return await readFile(join(storageDir, storageKey));
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      throw new NotFoundError();
    }
    throw err;
  }
}
