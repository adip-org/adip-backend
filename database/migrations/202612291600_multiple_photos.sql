-- CR-013: multiple photos per case (maximum 5, enforced in crop-reporting).
--
-- Before this change photos.case_id was UNIQUE and the service rejected
-- any second photo with 409. Now a case may carry up to 5 photos:
-- photoId in the API is the newest photo, photoIds lists all of them
-- oldest first, and the AI assessment still runs on the first photo
-- only (extra photos are for the extension worker).
--
-- Interplay with CR-006 (photo resubmission, unmerged PR #16): that
-- migration also drops photos_case_id_key and adds an index with the
-- same name. Both use IF EXISTS / IF NOT EXISTS, so applying both is
-- safe in either order; the second one is a no-op for these objects.

ALTER TABLE crop_reporting.photos
  DROP CONSTRAINT IF EXISTS photos_case_id_key;

CREATE INDEX IF NOT EXISTS photos_case_created_idx
  ON crop_reporting.photos (case_id, created_at DESC, id DESC);
