-- Worker approval (D8 / CR-011). Owner: Habib.
-- 1) A rejected worker gets an explicit status instead of reusing
--    'suspended' (which means a working account was switched off).
-- 2) Approving a worker inserts their woreda assignments, so the auth
--    runtime role needs INSERT on worker_assignments (it only had
--    SELECT; assignments were seed-only until now).

DO $$
DECLARE
  constraint_name TEXT;
BEGIN
  SELECT conname INTO constraint_name
    FROM pg_constraint
   WHERE conrelid = 'auth.users'::regclass
     AND contype = 'c'
     AND pg_get_constraintdef(oid) LIKE '%pending_approval%';
  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE auth.users DROP CONSTRAINT %I', constraint_name);
  END IF;
END
$$;

ALTER TABLE auth.users
  ADD CONSTRAINT users_status_check
  CHECK (status IN ('active', 'pending_approval', 'suspended', 'rejected'));

GRANT INSERT ON auth.worker_assignments TO adip_auth;
