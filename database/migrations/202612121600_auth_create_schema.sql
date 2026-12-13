-- auth schema: users, administrative areas (woredas), worker assignments.
-- Owner: Habib. Spec v0.4 §10.3, Tables 13–15.

CREATE SCHEMA IF NOT EXISTS auth;

CREATE TABLE auth.admin_areas (
  id   UUID PRIMARY KEY,
  name TEXT NOT NULL UNIQUE CHECK (char_length(name) BETWEEN 1 AND 200)
);

CREATE TABLE auth.users (
  id               UUID        PRIMARY KEY,
  phone_normalized TEXT        NOT NULL UNIQUE CHECK (phone_normalized ~ '^\+251[79][0-9]{8}$'),
  password_hash    TEXT        NOT NULL,
  role             TEXT        NOT NULL CHECK (role IN ('farmer', 'extension_worker')),
  woreda_id        UUID        NULL REFERENCES auth.admin_areas (id),
  active           BOOLEAN     NOT NULL DEFAULT true,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- A farmer belongs to exactly one woreda; workers use worker_assignments.
  CONSTRAINT users_farmer_has_woreda CHECK (role <> 'farmer' OR woreda_id IS NOT NULL)
);

CREATE TABLE auth.worker_assignments (
  worker_id UUID NOT NULL REFERENCES auth.users (id),
  area_id   UUID NOT NULL REFERENCES auth.admin_areas (id),
  PRIMARY KEY (worker_id, area_id)
);

CREATE INDEX worker_assignments_area_idx ON auth.worker_assignments (area_id);

-- Runtime role for the auth service: its own schema only, no DDL.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'adip_auth') THEN
    CREATE ROLE adip_auth NOLOGIN;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA auth TO adip_auth;
GRANT SELECT ON auth.admin_areas, auth.worker_assignments TO adip_auth;
GRANT SELECT, UPDATE ON auth.users TO adip_auth;
