-- Allow the crop-reporting runtime role to delete its own idempotency rows.
-- Do not edit 202612130300_crop_reporting_create_schema.sql: it granted
-- SELECT, INSERT, UPDATE on crop_reporting.mutation_keys, so the cases e2e
-- cleanup that deletes mutation_keys through the service pool failed with
-- "permission denied for table mutation_keys". DELETE is granted on this
-- table only; every other crop_reporting table keeps its existing grants.

GRANT DELETE ON crop_reporting.mutation_keys TO adip_crop_reporting;
