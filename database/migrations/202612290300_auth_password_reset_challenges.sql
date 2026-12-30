-- auth: forgot/reset password by SMS one-time code (CR-010). Owner: Habib.
-- One row per phone, keyed by SHA-256 of the normalized number so the
-- table holds no readable phone numbers. Ethiopian numbers are few enough
-- that the hash can be reversed by brute force, so treat this table as
-- personal data all the same. Rows are also kept for unregistered numbers
-- (user_id/vc NULL) so per-phone rate limiting does not reveal whether a
-- phone is registered. The code itself is never stored: vc is
-- AfroMessage's verification-session id, used server-side only.

CREATE TABLE auth.password_reset_challenges (
  phone_hash        TEXT        PRIMARY KEY
    CHECK (phone_hash ~ '^[0-9a-f]{64}$'),
  user_id           UUID        NULL,
  vc                TEXT        NULL
    CHECK (vc IS NULL OR char_length(vc) BETWEEN 1 AND 512),
  expires_at        TIMESTAMPTZ NULL,
  attempts          INTEGER     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  request_count     INTEGER     NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON auth.password_reset_challenges TO adip_auth;
