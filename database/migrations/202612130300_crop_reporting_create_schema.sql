-- crop_reporting schema: crops, cases, photos, jobs, mutation_keys, processed_events.
-- Owner: Henok. Spec v0.4 §10.3, Tables 16–19 & 25.

CREATE SCHEMA IF NOT EXISTS crop_reporting;

CREATE TABLE crop_reporting.crops (
  id   UUID PRIMARY KEY,
  name TEXT NOT NULL UNIQUE CHECK (char_length(btrim(name)) BETWEEN 1 AND 120)
);

CREATE TABLE crop_reporting.cases (
  id                  UUID        PRIMARY KEY,
  farmer_id           UUID        NOT NULL,
  woreda_id           UUID        NOT NULL,
  crop_id             UUID        NOT NULL REFERENCES crop_reporting.crops (id),
  symptoms            TEXT        NOT NULL CHECK (char_length(btrim(symptoms)) BETWEEN 1 AND 2000),
  status              TEXT        NOT NULL CHECK (status IN ('submitted', 'assessed', 'referred', 'answered')),
  referral_pending    BOOLEAN     NOT NULL DEFAULT false,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  referred_at         TIMESTAMPTZ NULL,
  assessment_snapshot JSONB       NULL,
  reply_snapshot      JSONB       NULL
);

CREATE INDEX cases_farmer_status_created_idx
  ON crop_reporting.cases (farmer_id, status, created_at DESC, id DESC);

CREATE INDEX cases_woreda_created_idx
  ON crop_reporting.cases (woreda_id, created_at DESC, id DESC);

CREATE TABLE crop_reporting.photos (
  id          UUID        PRIMARY KEY,
  case_id     UUID        NOT NULL UNIQUE REFERENCES crop_reporting.cases (id),
  storage_key TEXT        NOT NULL UNIQUE,
  mime        TEXT        NOT NULL CHECK (mime IN ('image/jpeg', 'image/png')),
  bytes       BIGINT      NOT NULL CHECK (bytes > 0 AND bytes <= 5242880),
  width       INTEGER     NOT NULL CHECK (width > 0 AND width <= 1600),
  height      INTEGER     NOT NULL CHECK (height > 0 AND height <= 1600),
  sha256      TEXT        NOT NULL CHECK (char_length(sha256) = 64),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE crop_reporting.jobs (
  id              UUID        PRIMARY KEY,
  case_id         UUID        NOT NULL REFERENCES crop_reporting.cases (id),
  kind            TEXT        NOT NULL CHECK (kind IN ('assessment', 'referral')),
  attempt_id      UUID        NOT NULL UNIQUE,
  payload         JSONB       NOT NULL,
  state           TEXT        NOT NULL CHECK (state IN ('queued', 'leased', 'completed', 'failed')),
  attempts        INTEGER     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  lease_until     TIMESTAMPTZ NULL,
  last_error_code TEXT        NULL
);

CREATE INDEX jobs_due_idx
  ON crop_reporting.jobs (state, next_at);

CREATE TABLE crop_reporting.mutation_keys (
  actor_id     UUID        NOT NULL,
  route        TEXT        NOT NULL,
  key          TEXT        NOT NULL,
  request_hash TEXT        NOT NULL,
  state        TEXT        NOT NULL CHECK (state IN ('in_progress', 'completed')),
  response     JSONB       NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (actor_id, route, key)
);

CREATE TABLE crop_reporting.processed_events (
  event_id     UUID        PRIMARY KEY,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Least-privilege runtime role for the crop-reporting service.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'adip_crop_reporting') THEN
    CREATE ROLE adip_crop_reporting NOLOGIN;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA crop_reporting TO adip_crop_reporting;
GRANT SELECT ON crop_reporting.crops TO adip_crop_reporting;
GRANT SELECT, INSERT, UPDATE ON
  crop_reporting.cases,
  crop_reporting.photos,
  crop_reporting.jobs,
  crop_reporting.mutation_keys,
  crop_reporting.processed_events
TO adip_crop_reporting;

-- Read-only lookup of woredas for GET /v1/admin-areas and woreda validation.
GRANT USAGE ON SCHEMA auth TO adip_crop_reporting;
GRANT SELECT ON auth.admin_areas TO adip_crop_reporting;
