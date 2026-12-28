-- Add per-destination delivery progress to the expert-review outbox.
-- Do not edit 202612130500_expert_review_create_schema.sql.

ALTER TABLE expert_review.outbox
  ADD COLUMN crop_delivered_at TIMESTAMPTZ NULL,
  ADD COLUMN notification_delivered_at TIMESTAMPTZ NULL,
  ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN next_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN lease_until TIMESTAMPTZ NULL,
  ADD COLUMN error_code TEXT NULL;

CREATE INDEX outbox_due_idx
  ON expert_review.outbox (next_at ASC)
  WHERE crop_delivered_at IS NULL OR notification_delivered_at IS NULL;
