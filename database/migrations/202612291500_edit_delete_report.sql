-- CR-007: farmer edit/delete of a submitted report before a worker opens
-- the referral.
--
-- cases.deleted_at: soft delete. The row stays for audit/reporting
-- integrity but every case query filters it out, queued jobs are failed
-- by the service, and photo assets are removed from storage.
--
-- referrals.opened_at/opened_by: stamped the first time a worker opens
-- the referral detail (the queue list does not stamp). Once stamped, the
-- farmer can no longer edit or delete the report.
--
-- referrals status gains 'cancelled': set atomically by expert-review
-- when the farmer deletes a report whose referral is still unopened.
-- Cancelled referrals leave the worker queue and cannot be answered.

ALTER TABLE crop_reporting.cases
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;

ALTER TABLE expert_review.referrals
  ADD COLUMN IF NOT EXISTS opened_at TIMESTAMPTZ NULL;

ALTER TABLE expert_review.referrals
  ADD COLUMN IF NOT EXISTS opened_by UUID NULL;

ALTER TABLE expert_review.referrals
  DROP CONSTRAINT IF EXISTS referrals_status_check;

ALTER TABLE expert_review.referrals
  ADD CONSTRAINT referrals_status_check
    CHECK (status IN ('open', 'answered', 'cancelled'));
