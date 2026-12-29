# CR-006 — Photo resubmission after a clearer-photo request

| Field | Entry |
| --- | --- |
| CR ID | CR-006 |
| Date recorded | 29 December 2026 |
| Requester | Eyobed Demissie (remaining-features list, item D2) |
| Severity | Medium. A `request_clearer_photo` reply is currently a dead end: the farmer cannot act on it. |
| Affected repositories | `adip-backend`, `adip-mobile` |

## Change

Worker replies already have two actions, `advise` and
`request_clearer_photo`, but before this change both ended the case:
crop-reporting projected every reply to status `answered`,
`POST /cases/{caseId}/photos` rejected any second photo (409, and
`photos.case_id` was UNIQUE), the expert-review referral stayed
`answered`, and `replies.referral_id` was UNIQUE so the worker could
not reply again even if the case came back.

This change makes the clearer-photo loop work end to end:

- A `request_clearer_photo` reply moves the case to the new status
  `photo_requested` instead of `answered`. The reply text is shown to
  the farmer as before.
- While `photo_requested`, `POST /cases/{caseId}/photos` accepts one
  replacement photo with the same validation and `Idempotency-Key`
  rules as the first upload. The old photo row is kept as history; the
  newest photo is the current one. In every other status a case that
  already has a photo still returns 409.
- A replacement photo re-queues AI assessment (the old assessment
  snapshot is cleared) and re-refers the case with reason
  `clearer_photo_submitted`, in the same transaction as the photo
  attach. The case returns to `submitted` with `referralPending` true,
  then `referred` once expert-review accepts. A confident new
  assessment does not close the case: the worker who asked for the
  photo decides.
- Expert-review reopens a referral answered with
  `request_clearer_photo` when the clearer photo is referred again, and
  the worker may reply again (one reply per round; an answered referral
  still rejects further replies).
- The mobile case detail shows the request and a "Send a clearer
  photo" action (camera or gallery) while `photo_requested`.

Contract: `docs/contracts/openapi.draft.yaml` 0.3.0 → 0.5.0 (0.4.0 is
used on the unmerged `feature/push-notifications` branch). The only
contract change is the added `photo_requested` case status and the
documented replacement-photo behaviour of the existing photo endpoint;
no new endpoint.

## Reason

Asking for a clearer photo is one of only two worker reply actions.
Without resubmission the farmer's only option is a brand-new report,
losing the case history, symptoms and the worker's context.

## Impact

- Requirements: D2 from the remaining-features list. Multiple photos
  per case as a farmer feature (D10) is not included: only one current
  photo, replaced only after a worker request.
- Interfaces: case `status` gains `photo_requested`; clients must
  handle it. Photo upload semantics widen only in that status.
- Data: migration `202612290100_photo_resubmission.sql` widens the
  case status check and drops the one-photo and one-reply uniqueness
  constraints, adding lookup indexes. No rows are rewritten.
- Tests: backend unit tests cover the reply decision after reopening
  and the resubmission upload trigger; mobile tests cover the fake
  repository resubmission and the new status parsing. Database-backed
  behaviour (migration, reopening, second reply) needs the e2e suites
  against PostgreSQL, which were not run for this change.
- Owners to review: Henok (crop-reporting, farmer features), Eyobed
  (expert-review).

## Evidence in Git

| Repository | Branch | What it contains |
| --- | --- | --- |
| adip-backend | `feature/photo-resubmission` | Status transition, replacement photo, re-assessment + re-referral, referral reopening, migration, contract 0.5.0, this CR |
| adip-mobile | `feature/photo-resubmission` | `photo_requested` status, clearer-photo action on case detail, fake repository support, en/am/om strings |

## Implementation status

On `feature/photo-resubmission` in both repositories. Not merged.

## Verification

Recorded in the pull request descriptions, including what was not run
(no Flutter or Docker in the environment used).

## CCB decision

| Field | Entry |
| --- | --- |
| Decision | |
| Date | |
| Members present | |
| Conditions | |
