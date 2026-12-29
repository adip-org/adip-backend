# Account deletion & data export (D13) — built slice and full design

Status: **export (auth only) built** on `feature/account-deletion-export`
(CR-015). **Deletion is spec-only in this slice** — deliberately. It is
destructive, spans every service, and needs the decisions below before
any code. Do not read this file as "deletion works".

## What is built

`GET /v1/me/export` (auth, signed-in user only, rate-limited 5/min,
JSON attachment): `exportedAt` + the account auth holds — id, role,
status, full name, phone, staff ID (workers), woredas, created-at.
No password hash, ever.

**Not in the export yet:** crop cases and photos (crop-reporting),
AI assessments, referrals and worker replies (expert-review),
notifications and device tokens (notifications), report aggregates.
A farmer exporting today gets their account, not their farm history.
That gap must be closed (below) before this is presented to users as
"download my data".

## Full export design (next slices, per service owner)

Each service exports only its own schema, behind an internal route
(`GET /v1/internal/users/{userId}/export`, service-token + allowlist),
and one public aggregator (auth, or a future account service) assembles
the document after checking the caller's JWT:

| Service | Owner | Export contents |
| --- | --- | --- |
| auth | Habib | Done in CR-015 (above). |
| crop-reporting | Henok | Cases (crop, symptoms, status, timestamps), photo metadata + photo files (Cloudinary assets — export as URLs with expiry, or a zip; decide size limits), AI assessment snapshots stored on the case. |
| ai-assessment | Daniel | Assessment jobs/results for the user's cases (if not already on the case). |
| expert-review | Eyobed | For a farmer: referrals about their cases + replies. For a worker: referrals they handled + replies they wrote. |
| notifications | Dureti | Inbox rows; device tokens should be listed by platform only, never the token value. |
| report-management | Robel + Eyobed | Stateless; nothing to export. |

Rules: export is read-only and idempotent; partial failure must say
which section failed, not silently omit it; large photo sets need an
async job + expiring download link rather than one HTTP response
(decide the threshold); every export is audit-logged (who, when —
never the contents).

## Deletion design (spec only — decisions needed first)

### The core choice: delete vs anonymise

FarmWise data is not only the farmer's: a case, its photo, the AI
assessment and the worker's reply are also the woreda's disease
surveillance record and the worker's work record. Two defensible
policies:

- **Hard delete everything** the user created: simplest to explain,
  destroys surveillance history and leaves worker replies pointing at
  nothing.
- **Anonymise and retain**: delete identity (name, phone, password,
  device tokens), keep the case/photo/reply under a tombstone user id
  for aggregate reporting. Preserves public-health value; harder to
  explain, and photos/symptoms may still identify a farm.

Recommendation: anonymise-retain for cases/referrals/replies,
hard-delete for identity, credentials, device tokens and inbox.
**This is a product/CCB decision, not an engineering default** — it is
the first question in CR-015's follow-ups.

### Per-service deletion behaviour (under anonymise-retain)

| Service | On account deletion |
| --- | --- |
| auth | Replace name/phone with tombstone values, randomise password hash, status → `deleted` (new), remove worker assignments + requested woreda, free the phone number for re-registration (unique constraint: tombstone phone must not collide). Invite code `used_by` keeps the tombstone id. |
| crop-reporting | Cases keep crop/symptoms/status under tombstone farmer id; photos: decide — delete Cloudinary assets (safest for privacy) vs retain for surveillance. Deleting the asset must also clear `public_id`/`secure_url`. |
| ai-assessment | Jobs/results follow the case; no identity stored beyond case id (verify). |
| expert-review | Referrals/replies retained under tombstone ids (farmer or worker). A worker's past advice stays attributable to "former worker", not a person. |
| notifications | Delete inbox rows and device tokens outright; cancel pending outbox deliveries to the user. |
| report-management | Stateless; aggregates change only via the above. |

### Mechanics and safeguards (required before implementation)

1. **Confirmation + cooling-off:** password re-entry in the app, then
   a grace period (e.g. 14 days, account suspended immediately,
   deletion executed after) with a cancel path. Immediate irreversible
   deletion from a shared phone is a footgun.
2. **Orchestration:** one deletion request row (auth) with per-service
   state; internal `POST /v1/internal/users/{userId}/delete` per
   service, idempotent, retried until each acknowledges; auth identity
   is tombstoned **last**, so a half-deleted account can still be
   found and finished. No distributed transaction exists — design for
   partial failure and a visible stuck state, not silent success.
3. **Tokens:** access tokens are stateless JWTs; a deleted user must
   fail `GET /me` and every service's identity check at once (auth
   internal lookup already 404s non-active users — verify each service
   actually checks, and token TTL bounds the rest).
4. **Workers:** deleting a worker with open referrals must reassign or
   close them first (office decision); a farmer with a case awaiting a
   reply should be warned the reply will never arrive.
5. **Backups/logs:** deletion does not reach backups or logs; state a
   retention window. Logs must never have contained phone/symptoms/
   photos in the first place (existing rule).
6. **Audit:** record that a deletion happened (tombstone id, date,
   requested-by) without retaining the deleted identity.
7. **Mobile:** account screen entry, password confirmation, plain
   language (en/am/om, native review) about what is kept anonymised,
   sign-out + local data wipe (tokens, push registration, drafts).

### Open questions for the team/CCB

- Delete vs anonymise-retain (above), and photo retention specifically.
- Grace period length; can the office delete/suspend on request by
  phone for farmers without the app?
- Re-registration with the same phone after deletion: allowed at once?
- Export format for photos (zip vs links) and size/async threshold.
- Legal/course requirements: is either feature required for the
  submission, or is the spec itself the deliverable?
