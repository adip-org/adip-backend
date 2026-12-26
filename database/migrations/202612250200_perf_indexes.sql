-- Performance partial indexes for durable assessment and referral job polling.

CREATE INDEX IF NOT EXISTS jobs_assessment_due_idx
  ON crop_reporting.jobs (next_at ASC)
  WHERE kind = 'assessment' AND state IN ('queued', 'leased');

CREATE INDEX IF NOT EXISTS jobs_referral_due_idx
  ON crop_reporting.jobs (next_at ASC)
  WHERE kind = 'referral' AND state IN ('queued', 'leased');
