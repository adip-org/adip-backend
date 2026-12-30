-- CR-006: photo resubmission after a request_clearer_photo reply.
--
-- Before this change a clearer-photo request was a dead end: the case was
-- marked answered, photos.case_id was UNIQUE so a second photo could not
-- be stored, the referral stayed answered, and replies.referral_id was
-- UNIQUE so the worker could not reply again.
--
-- Now: the case waits in photo_requested, the farmer may upload one
-- replacement photo (the old photo row stays as history; the newest row
-- is the current photo), the case is re-assessed and re-referred, the
-- referral reopens, and the worker may reply again. One reply per round
-- is enforced in expert-review by the referral status, not by uniqueness.

ALTER TABLE crop_reporting.cases
  DROP CONSTRAINT IF EXISTS cases_status_check;

ALTER TABLE crop_reporting.cases
  ADD CONSTRAINT cases_status_check
    CHECK (status IN ('submitted', 'assessed', 'referred', 'answered',
                      'photo_requested'));

ALTER TABLE crop_reporting.photos
  DROP CONSTRAINT IF EXISTS photos_case_id_key;

CREATE INDEX IF NOT EXISTS photos_case_created_idx
  ON crop_reporting.photos (case_id, created_at DESC, id DESC);

ALTER TABLE expert_review.replies
  DROP CONSTRAINT IF EXISTS replies_referral_id_key;

CREATE INDEX IF NOT EXISTS replies_referral_created_idx
  ON expert_review.replies (referral_id, created_at DESC, id DESC);
