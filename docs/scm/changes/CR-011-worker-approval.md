# CR-011 — Approve or reject pending extension workers (internal office endpoints)

| Field | Entry |
| --- | --- |
| CR ID | CR-011 |
| Date recorded | 29 December 2026 |
| Requester | Eyobed Demissie (remaining-features list, item D8) |
| Implemented by | Habib Elias |
| Severity | High. Workers who sign up with an invite code stay `pending_approval` forever: the only approval path is `database/scripts/approve-worker.mjs` (`npm run auth:pending` / `auth:approve`), which needs the database **owner** connection (`MIGRATION_DATABASE_URL`), approves by phone number, and cannot reject anyone. There is no service endpoint an office tool or future admin page can call. |
| Affected repositories | `adip-backend` (auth) only. No mobile change in this slice. |

## Change

This request brings **worker approval** into scope as internal office
endpoints. It deliberately does **not** add an admin role or an admin
dashboard UI; that decision (web page vs app role) is still open and is
specified in `docs/features/worker-approval.md`.

- Backend (auth): `GET /v1/internal/worker-approvals` lists pending
  workers (oldest first, with phone and requested woreda for the office);
  `POST /v1/internal/worker-approvals/{userId}/approve` activates a
  worker and assigns woredas (body `woredaIds` optional — default is the
  woreda requested at sign-up — plus optional `staffId`) in one
  transaction; `POST /v1/internal/worker-approvals/{userId}/reject`
  sets the new status `rejected`. Approve/reject are safe to retry;
  deciding a worker who is not pending is 409 `WORKER_NOT_PENDING`;
  an unknown or non-worker id is 404.
- Guard: existing `ServiceTokenGuard` + caller allowlist with one new
  caller name, `admin-console`. The operator adds
  `admin-console:<secret>` to auth's `INTERNAL_SERVICE_CREDENTIALS`
  and gives that secret only to the office tool. Until then every call
  fails closed with 401. No user JWT, farmer, or worker token can call
  these routes.
- Data: one migration — `auth.users.status` check widened with
  `rejected`, and `GRANT INSERT` on `auth.worker_assignments` to the
  auth runtime role (assignments were seed-only before).
- Sign-in: a `rejected` worker gets the generic invalid-credentials
  error, like a suspended account. The API does not tell them the
  decision.
- Contract: `openapi.draft.yaml` 0.4.0 → 0.5.0 (three internal paths,
  `PendingWorker` / `WorkerApproval` / `WorkerRejection` schemas).

## Privacy rules

- The pending list contains phone numbers. It is internal-only, for the
  office deciding the application, and must never be logged or exposed
  to clients. Approval/rejection responses contain no phone number.
- The optional reject `reason` is accepted for the caller's records but
  is **not stored** in this slice; storing decision notes needs an
  audit design (who decided, when) first — see the feature spec.

## Reason

CR-001 let workers self-register as `pending_approval` "until the
office approves them"; the stopgap is a script holding the database
owner credential, with no reject path. The office needs a
least-privilege service endpoint to decide through, without
inventing an admin role across all six services and the app before the
team has decided what an admin is.

## Impact

- Requirements: completes the CR-001 worker flow end to end.
- Interfaces: three internal auth endpoints; no public/mobile change.
- Data: one status value, one grant. No table or column added.
- Dependencies: none. No new packages.
- Operations: one new service credential (`admin-console`) to provision;
  the approve-worker script can be retired once the office uses the
  endpoints (it is left untouched in this slice)
  for auth only; it must not be copied into other services' env or the
  mobile config. There is still no UI — the office calls the API (or a
  future admin page does) until the admin-role decision is made.
- Tests: unit tests for `WorkerApprovalService` (list, default
  woreda, dedupe/trim, non-woreda 400, 404/409 mapping, safe retries).
  Repository SQL and the migration need a database to verify (e2e).

## Implementation status

On `feature/worker-approval` in `adip-backend`. Not merged.

## Verification

Recorded in the pull request.

## CCB decision

| Field | Entry |
| --- | --- |
| Decision | |
| Date | |
| Members present | |
| Conditions | |
