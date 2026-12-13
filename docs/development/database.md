# PostgreSQL, migrations and synthetic seed

Retain pg and parameterized SQL; PostgreSQL 17 proposed. Pool injected into repositories/infrastructure only. Explicit BEGIN/COMMIT/ROLLBACK with one checked-out client across participating repositories. No SQL strings with interpolated input. Runtime roles per schema, migration role separate; no runtime DDL or other service schema access. Use snake_case database names, UUID keys, UTC timestamptz, foreign keys within ownership and explicit logical external IDs. Migrations ordered and tracked in a ledger, apply once through designated runner, fail on partial or invalid migration; do not edit applied migration, add corrective one. Test empty database and upgrade from previous release.

| Schema | Minimum tables/constraints |
|---|---|
| auth | users unique normalized phone; admin_areas; worker_assignments unique worker+area |
| crop_reporting | crops; cases unique id, farmer, woreda, status; photos unique case; durable jobs unique logical attempt; mutation keys |
| ai_assessment | assessments unique attemptId; provider metadata, result, nullable confidence, reason |
| expert_review | referrals unique case for this scope; replies unique referral; outbox unique eventId with per-destination delivery progress; mutation keys |
| notifications | notifications unique eventId; recipient/case/readAt; no direct case table access |
| report_management | stateless, scoped service API queries |

Use atomic uniqueness constraints, not check-then-insert. Job/outbox claim in short transaction with lease and `FOR UPDATE SKIP LOCKED`; release transaction before HTTP call, retry with stable IDs, capped backoff and recover expired leases. Persistent failed jobs visible to operator; no silent drop. File writes and SQL are not atomic: validate temp file, atomic rename where possible, persist metadata/jobs transaction, reconcile orphan/missing files on startup or maintenance. Do not delete saved case on AI failure.

Seed synthetic farmer-a/b, expert-a/b, woreda-a/b, crops; expert-a assigned only A, expert-b only B. Use UUID fixtures from contract guide, actual test credentials supplied privately by Habib. Seed idempotently on disposable DB only; never reset staging/release without approval. Daniel records exact migration/seed scripts and evidence after implementing them; no scripts are supplied here. Original broader ADIP schema is reference only, not an executable migration for this scope.
