# CR-015 — Account data export (auth slice) and account-deletion design

| Field | Entry |
| --- | --- |
| CR ID | CR-015 |
| Date recorded | 29 December 2026 |
| Requester | Eyobed Demissie (remaining-features list, item D13) |
| Implemented by | Habib Elias |
| Severity | Medium. Users cannot see or take away the data FarmWise holds about them, and there is no designed way to delete an account; both touch every service, so the design must be agreed before destructive code exists. |
| Affected repositories | `adip-backend` (auth) in this slice. Full export/deletion will touch all services and `adip-mobile`. |

## Change

This slice brings **own-account export from auth** into scope and
records the **design** for full export and account deletion. It does
**not** implement deletion, and it does not export other services'
data. Both limits are deliberate and stated in the API description.

- Backend (auth): `GET /v1/me/export` for the signed-in user (any
  active role), rate-limited 5/min, returned as a JSON attachment:
  `exportedAt` plus id, role, status, full name, phone, staff ID,
  woredas and account created-at. The user id comes from the verified
  token, never from the request. No password hash or token material.
- Design: `docs/features/account-deletion-export.md` — per-service
  export contents and aggregation shape; deletion as
  anonymise-and-retain (recommended) vs hard delete, per-service
  behaviour for photos/cases/referrals/notifications, orchestration
  with per-service acknowledgement, grace period, token invalidation,
  worker open-referral handling, and open CCB questions.
- Contract: `openapi.draft.yaml` 0.4.0 → 0.5.0 (`/me/export`,
  `AccountExport` schema, described as auth-only).

## Privacy rules

- Export returns personal data only to its owner, behind JWT +
  active-account check, rate-limited. It is never logged.
- Until the other services' sections exist, the export must not be
  presented in the app as "all my data" — it is the account section.
- Deletion, when built, must follow the safeguards in the design doc
  (password confirmation, grace period, idempotent per-service steps,
  identity tombstoned last). No destructive cross-service code lands
  on the strength of this CR alone; each service's deletion step is
  its owner's reviewed slice.

## Reason

D13 asks for account deletion / data export. Export of the account
record is safe to build now; deletion without an agreed
delete-vs-anonymise policy could destroy woreda disease-surveillance
history or, conversely, retain identifiable farm data against a
user's wishes. The design doc makes that choice explicit for the CCB.

## Impact

- Requirements: partial — account export done; full export and
  deletion designed, not built.
- Interfaces: one public auth endpoint. No internal or mobile change.
- Data: none. No migration.
- Dependencies: none. No new packages.
- Operations: none.
- Tests: unit tests added to `profile.service.spec.ts` (farmer
  export without hash, worker export, unknown/inactive refused).

## Implementation status

On `feature/account-deletion-export` in `adip-backend`. Not merged.
Deletion and cross-service export: spec only.

## Verification

Recorded in the pull request.

## CCB decision

| Field | Entry |
| --- | --- |
| Decision | |
| Date | |
| Members present | |
| Conditions | |
