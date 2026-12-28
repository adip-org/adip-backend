-- Account & profile (F06–F09, E05–E08). Owner: Habib.
-- The worker account screen shows a staff ID "set by your office". Sign-up still uses
-- invite codes (202612130200); this column is an office record only: nullable, never
-- set by the worker, and never required to sign in.

ALTER TABLE auth.users
  ADD COLUMN staff_id TEXT NULL
    CHECK (staff_id IS NULL OR char_length(btrim(staff_id)) BETWEEN 1 AND 64);
