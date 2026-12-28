import { HttpStatus } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { AppError } from '@app/common';

/**
 * Crop-photo intake and storage contract.
 *
 * Intake is deliberately relaxed for raw phone photos: JPEG, PNG, WebP or
 * HEIC up to 15 MiB, with no dimension limit. The storage adapter applies a
 * Cloudinary incoming transformation, so the stored asset is always a JPEG
 * of at most 1600px on its longest edge. The endpoint, the multipart field
 * name (`photo`) and the idempotency contract are unchanged.
 */
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024; // 15 MiB
export const MAX_PHOTO_EDGE_PX = 1600;

export type PhotoMime =
  'image/jpeg' | 'image/png' | 'image/webp' | 'image/heic' | 'image/heif';

export interface ValidatedPhoto {
  /** Mime type sniffed from the uploaded bytes (before transformation). */
  mime: PhotoMime;
  /** Size of the uploaded bytes. */
  bytes: number;
  /** Uploaded dimensions when they can be read cheaply; 0 when unknown (HEIC). */
  width: number;
  height: number;
  /** SHA-256 of the uploaded bytes; doubles as the idempotency request hash. */
  sha256: string;
}

/** A photo as stored by the storage adapter (after transformation). */
export interface StoredPhoto {
  publicId: string;
  secureUrl: string;
  /** Stored assets are always JPEG after the incoming transformation. */
  mime: 'image/jpeg';
  bytes: number;
  width: number;
  height: number;
}

/**
 * Vendor boundary for crop photos. The Cloudinary adapter in
 * `adapters/cloudinary-photo-storage.ts` is the only implementation;
 * tests substitute a fake through this token.
 */
export interface PhotoStorage {
  upload(publicId: string, buffer: Buffer): Promise<StoredPhoto>;
  delete(publicId: string): Promise<void>;
  download(secureUrl: string): Promise<Buffer>;
}

export const PHOTO_STORAGE = Symbol('PHOTO_STORAGE');

/** Deterministic Cloudinary public_id for a case photo. */
export function photoPublicId(caseId: string, photoId: string): string {
  return `adip/cases/${caseId}/${photoId}`;
}

const UNSUPPORTED_MESSAGE = 'Choose a valid JPEG, PNG, WebP or HEIC photo.';

function unsupported(): AppError {
  return new AppError(
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    'UNSUPPORTED_MEDIA',
    UNSUPPORTED_MESSAGE,
  );
}

function parsePngDimensions(buf: Buffer): { width: number; height: number } {
  // PNG IHDR starts at byte 8 (4-byte length, 4-byte 'IHDR', 4-byte width, 4-byte height).
  if (buf.length < 24 || buf.toString('ascii', 12, 16) !== 'IHDR') {
    throw unsupported();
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
  throw unsupported();
}

function parseWebpDimensions(buf: Buffer): { width: number; height: number } {
  // RIFF header (12 bytes) then the first chunk FourCC at byte 12.
  if (buf.length < 21) throw unsupported();
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X') {
    // Extended: canvas width/height are 24-bit little-endian (value + 1).
    if (buf.length < 30) throw unsupported();
    return {
      width: buf.readUIntLE(24, 3) + 1,
      height: buf.readUIntLE(27, 3) + 1,
    };
  }
  if (chunk === 'VP8L') {
    // Lossless: 0x2f signature, then 14-bit width-1 and height-1 packed LE.
    if (buf.length < 25 || buf[20] !== 0x2f) throw unsupported();
    const bits = buf.readUInt32LE(21);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }
  if (chunk === 'VP8 ') {
    // Lossy: 3-byte frame tag, 3-byte magic, then 14-bit dimensions.
    if (
      buf.length < 30 ||
      buf[23] !== 0x9d ||
      buf[24] !== 0x01 ||
      buf[25] !== 0x2a
    ) {
      throw unsupported();
    }
    return {
      width: buf.readUInt16LE(26) & 0x3fff,
      height: buf.readUInt16LE(28) & 0x3fff,
    };
  }
  throw unsupported();
}

// ISO-BMFF major brands for HEIC/HEIF still images (iPhone photos).
const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx']);
const HEIF_BRANDS = new Set(['mif1', 'msf1', 'heim', 'heis', 'hevm', 'hevs']);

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
      'Photo exceeds 15 MiB limit.',
    );
  }

  let mime: PhotoMime;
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
  } else if (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    mime = 'image/webp';
    dims = parseWebpDimensions(buf);
  } else if (
    buf.length >= 12 &&
    buf.toString('ascii', 4, 8) === 'ftyp' &&
    (HEIC_BRANDS.has(buf.toString('ascii', 8, 12)) ||
      HEIF_BRANDS.has(buf.toString('ascii', 8, 12)))
  ) {
    mime = HEIC_BRANDS.has(buf.toString('ascii', 8, 12))
      ? 'image/heic'
      : 'image/heif';
    // HEIC dimensions live in the ispe box; Cloudinary reports the stored
    // dimensions after transformation, so they are not parsed here.
    dims = { width: 0, height: 0 };
  } else {
    throw unsupported();
  }

  if (mime !== 'image/heic' && mime !== 'image/heif') {
    if (dims.width <= 0 || dims.height <= 0) {
      throw unsupported();
    }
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
