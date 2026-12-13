-- Self-registration (proposed change, pending CR): farmers register and are active at once;
-- extension workers register as pending_approval until their office approves them.
-- Owner: Habib. Replaces the boolean `active` with an explicit `status`.

ALTER TABLE auth.users ADD COLUMN full_name TEXT;
UPDATE auth.users SET full_name = 'Demo user' WHERE full_name IS NULL;
ALTER TABLE auth.users
  ALTER COLUMN full_name SET NOT NULL,
  ADD CONSTRAINT users_full_name_length CHECK (char_length(btrim(full_name)) BETWEEN 1 AND 120);

ALTER TABLE auth.users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'
  CHECK (status IN ('active', 'pending_approval', 'suspended'));
UPDATE auth.users SET status = CASE WHEN active THEN 'active' ELSE 'suspended' END;
ALTER TABLE auth.users DROP COLUMN active;

-- Worker sign-up details, kept for the approving office.
ALTER TABLE auth.users
  ADD COLUMN staff_id TEXT NULL CHECK (staff_id IS NULL OR char_length(staff_id) BETWEEN 1 AND 64),
  ADD COLUMN requested_woreda_id UUID NULL REFERENCES auth.admin_areas (id);

-- A worker always says which woreda they serve.
ALTER TABLE auth.users ADD CONSTRAINT users_worker_signup_complete
  CHECK (role <> 'extension_worker' OR status = 'active' OR (staff_id IS NOT NULL AND requested_woreda_id IS NOT NULL));

CREATE INDEX users_pending_idx ON auth.users (created_at) WHERE status = 'pending_approval';

GRANT INSERT ON auth.users TO adip_auth;
