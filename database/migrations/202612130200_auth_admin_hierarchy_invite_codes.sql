-- 1) Ethiopian 3-level administrative divisions: region › zone › woreda.
--    Reference data: database/reference/eth_admin_areas.csv (OCHA COD-AB, CC BY-IGO),
--    loaded by database/seeds/000_admin_areas.mjs.
-- 2) Extension worker sign-up uses single-use invite codes instead of a staff ID.
-- Owner: Habib. Approved change (registration CR).

-- ---------- 1. Administrative hierarchy ----------
ALTER TABLE auth.admin_areas
  ADD COLUMN level TEXT NOT NULL DEFAULT 'woreda'
    CHECK (level IN ('region', 'zone', 'woreda')),
  ADD COLUMN parent_id UUID NULL REFERENCES auth.admin_areas (id),
  ADD COLUMN pcode TEXT NULL UNIQUE;
ALTER TABLE auth.admin_areas ALTER COLUMN level DROP DEFAULT;

-- Woreda names repeat across Ethiopia; a name is unique only within its parent.
ALTER TABLE auth.admin_areas DROP CONSTRAINT admin_areas_name_key;
ALTER TABLE auth.admin_areas
  ADD CONSTRAINT admin_areas_parent_name_key UNIQUE NULLS NOT DISTINCT (parent_id, name);

-- Regions have no parent; zones and woredas always have one. NOT VALID because rows
-- seeded before this migration get their parents from the next seed run; every new
-- or changed row is checked.
ALTER TABLE auth.admin_areas
  ADD CONSTRAINT admin_areas_parent_by_level
  CHECK ((level = 'region') = (parent_id IS NULL)) NOT VALID;

CREATE INDEX admin_areas_parent_idx ON auth.admin_areas (parent_id, name);

-- ---------- 2. Invite codes replace staff IDs ----------
ALTER TABLE auth.users DROP CONSTRAINT users_worker_signup_complete;
ALTER TABLE auth.users DROP COLUMN staff_id;
ALTER TABLE auth.users ADD CONSTRAINT users_worker_signup_complete
  CHECK (role <> 'extension_worker' OR status = 'active' OR requested_woreda_id IS NOT NULL);

CREATE TABLE auth.invite_codes (
  code       TEXT        PRIMARY KEY CHECK (code ~ '^[A-Z0-9]{4}-[A-Z0-9]{4}$'),
  -- When set, the code only works for this woreda.
  woreda_id  UUID        NULL REFERENCES auth.admin_areas (id),
  -- Who the office issued it to (for the office's records only).
  issued_to  TEXT        NULL CHECK (issued_to IS NULL OR char_length(issued_to) <= 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Single use: one code, one staff member, ever.
  used_by    UUID        NULL UNIQUE REFERENCES auth.users (id),
  used_at    TIMESTAMPTZ NULL,
  CONSTRAINT invite_codes_used_pair CHECK ((used_by IS NULL) = (used_at IS NULL))
);

CREATE INDEX invite_codes_unused_idx ON auth.invite_codes (created_at) WHERE used_by IS NULL;

GRANT SELECT, UPDATE ON auth.invite_codes TO adip_auth;
