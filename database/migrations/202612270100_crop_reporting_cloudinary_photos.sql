-- Crop photos move from local disk (PHOTO_STORAGE_DIR) to Cloudinary.
--
-- New rows store the deterministic Cloudinary public_id
-- (adip/cases/{caseId}/{photoId}) and its secure_url. secure_url is
-- server-side only: GET photo endpoints keep proxying bytes after the
-- existing authorization checks, and no DTO exposes the URL.
-- storage_key is kept (nullable) for legacy local-disk rows and mirrors
-- public_id on new rows.
--
-- Intake is relaxed for raw phone photos (JPEG/PNG/WebP/HEIC, <=15 MiB,
-- any dimensions); a Cloudinary incoming transformation stores a JPEG of
-- at most 1600px per edge, so mime/bytes/width/height describe the stored
-- asset. The checks below are widened to match the relaxed intake and to
-- never reject a stored asset on dimensions alone.

ALTER TABLE crop_reporting.photos
  ADD COLUMN public_id TEXT NULL,
  ADD COLUMN secure_url TEXT NULL;

CREATE UNIQUE INDEX photos_public_id_key
  ON crop_reporting.photos (public_id)
  WHERE public_id IS NOT NULL;

ALTER TABLE crop_reporting.photos
  ALTER COLUMN storage_key DROP NOT NULL;

-- Replace the original inline checks (auto-named by PostgreSQL).
ALTER TABLE crop_reporting.photos
  DROP CONSTRAINT IF EXISTS photos_mime_check,
  DROP CONSTRAINT IF EXISTS photos_bytes_check,
  DROP CONSTRAINT IF EXISTS photos_width_check,
  DROP CONSTRAINT IF EXISTS photos_height_check;

ALTER TABLE crop_reporting.photos
  ADD CONSTRAINT photos_mime_check
    CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp',
                    'image/heic', 'image/heif')),
  ADD CONSTRAINT photos_bytes_check
    CHECK (bytes > 0 AND bytes <= 15728640),
  ADD CONSTRAINT photos_width_check
    CHECK (width > 0),
  ADD CONSTRAINT photos_height_check
    CHECK (height > 0),
  ADD CONSTRAINT photos_cloudinary_pair_check
    CHECK ((public_id IS NULL) = (secure_url IS NULL));
