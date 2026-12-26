-- expert_review schema: one referral per case, one reply, undelivered outbox, mutation keys.
-- Owner: Eyobed. Spec v0.4 expert review. Delivery of WorkerReplied is a later step.

CREATE SCHEMA IF NOT EXISTS expert_review;

CREATE TABLE expert_review.referrals (
  id          UUID        PRIMARY KEY,
  case_id     UUID        NOT NULL UNIQUE,
  farmer_id   UUID        NOT NULL,
  woreda_id   UUID        NOT NULL,
  reason      TEXT        NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 200),
  status      TEXT        NOT NULL CHECK (status IN ('open', 'answered')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  answered_at TIMESTAMPTZ NULL
);

CREATE INDEX referrals_woreda_status_created_idx
  ON expert_review.referrals (woreda_id, status, created_at DESC, id DESC);

CREATE TABLE expert_review.replies (
  id          UUID        PRIMARY KEY,
  referral_id UUID        NOT NULL UNIQUE REFERENCES expert_review.referrals (id),
  case_id     UUID        NOT NULL,
  worker_id   UUID        NOT NULL,
  action      TEXT        NOT NULL CHECK (action IN ('advise', 'request_clearer_photo')),
  message     TEXT        NOT NULL CHECK (char_length(btrim(message)) BETWEEN 1 AND 4000),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE expert_review.outbox (
  event_id     UUID        PRIMARY KEY,
  case_id      UUID        NOT NULL,
  reply_id     UUID        NOT NULL UNIQUE,
  recipient_id UUID        NOT NULL,
  occurred_at  TIMESTAMPTZ NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE expert_review.mutation_keys (
  actor_id     UUID        NOT NULL,
  route        TEXT        NOT NULL,
  key          TEXT        NOT NULL,
  request_hash TEXT        NOT NULL,
  state        TEXT        NOT NULL CHECK (state IN ('in_progress', 'completed')),
  response     JSONB       NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (actor_id, route, key)
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'adip_expert_review') THEN
    CREATE ROLE adip_expert_review NOLOGIN;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA expert_review TO adip_expert_review;
GRANT SELECT, INSERT, UPDATE ON
  expert_review.referrals,
  expert_review.replies,
  expert_review.outbox,
  expert_review.mutation_keys
TO adip_expert_review;
