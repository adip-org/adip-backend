-- ai_assessment schema: assessment attempts and provider outcomes.
-- Owner: Daniel. Spec v0.4 & docs/development/database.md.

CREATE SCHEMA IF NOT EXISTS ai_assessment;

CREATE TABLE ai_assessment.assessments (
  attempt_id UUID        PRIMARY KEY,
  case_id    UUID        NOT NULL,
  photo_id   UUID        NOT NULL,
  crop_id    UUID        NOT NULL,
  provider   TEXT        NOT NULL CHECK (char_length(btrim(provider)) BETWEEN 1 AND 64),
  model      TEXT        NOT NULL CHECK (char_length(btrim(model)) BETWEEN 1 AND 128),
  outcome    TEXT        NOT NULL CHECK (outcome IN ('pending', 'successful', 'uncertain', 'unsupported', 'failed')),
  label      TEXT        NULL,
  confidence NUMERIC(5,4) NULL CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  reason     TEXT        NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX assessments_case_created_idx
  ON ai_assessment.assessments (case_id, created_at DESC);

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'adip_ai_assessment') THEN
    CREATE ROLE adip_ai_assessment NOLOGIN;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA ai_assessment TO adip_ai_assessment;
GRANT SELECT, INSERT ON ai_assessment.assessments TO adip_ai_assessment;
