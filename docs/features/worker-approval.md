# Worker approval (D8) — what is built, and the admin UI still to decide

Status: backend slice on `feature/worker-approval` (CR-011). **No admin
role and no UI yet** — this file is the spec for that decision.

## The problem

Extension workers sign up with a single-use invite code and are stored
as `pending_approval` (CR-001). Until CR-011 nothing could approve
them through the service: no endpoint and no screen. The stopgap is
`database/scripts/approve-worker.mjs` (`npm run auth:pending` /
`auth:approve -- <phone> [staffId]`), run with the database owner
connection; it cannot reject anyone. A pending worker who
tries to sign in gets 403 `ACCOUNT_PENDING_APPROVAL`.

## What CR-011 builds (internal only)

All routes are in auth, guarded by `ServiceTokenGuard` with the single
allowed caller `admin-console`:

| Route | Effect |
| --- | --- |
| `GET /v1/internal/worker-approvals` | Pending workers, oldest first: id, name, phone, requested woreda, sign-up time. |
| `POST /v1/internal/worker-approvals/{userId}/approve` | Status → `active`; woreda assignments inserted in the same transaction. Body: optional `woredaIds` (default: requested woreda), optional `staffId`. Safe to retry. |
| `POST /v1/internal/worker-approvals/{userId}/reject` | Status → `rejected` (new). Sign-in then fails with the generic invalid-credentials error. Safe to retry. Deciding a non-pending worker → 409. |

Provisioning: an operator adds `admin-console:<secret of 16+ chars>` to
auth's `INTERNAL_SERVICE_CREDENTIALS` and gives the secret only to the
office tool. With no such entry, all three routes return 401. The
secret is a shared office credential, not a person: it cannot say
*who* approved a worker. That is the main limit of this slice.

## Decision still needed: who is an admin?

Options, in increasing size:

1. **Office tool / script (now).** Someone with the `admin-console`
   secret calls the API (curl, Postman, a small script), replacing
   the owner-credential `approve-worker.mjs` script. Works today;
   no per-person audit; secret handling is manual.
2. **Web admin page.** A small page (separate from the mobile app)
   holding the credential server-side, listing pending workers with
   approve/reject buttons. Needs: where it is hosted, who can open it
   (its own login?), and it still shares one credential unless it adds
   per-admin accounts.
3. **Admin role in the app.** A third role (`admin`) in auth, the JWT,
   every service's role checks, the contract, and mobile navigation.
   Biggest change; touches all owners. Only worth it if admins must
   work from phones in the field.

Recommendation: keep (1) for the course submission, decide (2) vs (3)
with Eyobed/the office before real deployment. Do not add the role
speculatively.

## Follow-ups whichever option is chosen

- **Audit trail:** record who decided, when, and the reject reason
  (today `reason` is accepted but not stored). Needs an
  `auth.worker_decisions` table or columns + a migration, and a real
  admin identity to record — pointless with a shared secret.
- **Notify the worker:** approval/rejection currently tells the worker
  nothing (push/SMS to workers does not exist; CR-004/005 are
  farmer-only). The office must contact them out of band.
- **Re-approval after rejection:** rejected is final in CR-011 (409).
  If the office rejects by mistake, the worker must sign up again —
  but their phone is taken and their invite code is spent. Decide
  whether a `rejected → pending_approval` reset is needed.
- **Assignment changes after approval:** approve sets assignments;
  changing them later (transfer, extra woreda, suspension) has no
  endpoint yet.
- **Invite-code issuing** is also manual (seed/SQL) today; an admin UI
  would naturally own that too.
