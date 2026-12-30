# CR-013 — Multiple photos per case (maximum 5)

| Field | Entry |
| --- | --- |
| CR ID | CR-013 |
| Date recorded | 29 December 2026 |
| Requester | Eyobed Demissie (remaining-features list, item D10) |
| Severity | Medium. One photo often does not show a crop problem (leaf top, leaf underside, whole plant, stem); farmers currently have to choose a single view. |
| Affected repositories | `adip-backend`, `adip-mobile` |

## Change

- `POST /cases/{caseId}/photos` accepts additional photos for the same
  case, up to **5 photos per case**, with the same validation and
  `Idempotency-Key` rules per upload. The sixth upload returns 409
  before anything is uploaded to storage.
- The case DTO gains `photoIds` (every photo, oldest first).
  `photoId` keeps its meaning as the current photo and is now the
  **newest** photo, so existing clients show the latest view.
- **AI choice, documented:** the AI assessment runs on the **first**
  photo only. Extra photos do not re-queue assessment — that would
  spend AI calls per upload and could flip a result the farmer or
  worker already saw. Extra photos are evidence for the extension
  worker, who receives the same `photoIds` list. The deliberate
  exception is CR-006 resubmission after `request_clearer_photo`,
  which re-queues explicitly.
- Mobile case detail shows a photo grid (all photos) and an
  "Add photo" action while the case has fewer than 5 photos and is
  unanswered. The new-report flow still starts with one photo; more
  are added from the case detail. That keeps the submission flow and
  its idempotency handling unchanged.

Contract: `docs/contracts/openapi.draft.yaml` 0.4.0 → 0.7.0. Version
arithmetic assumes CR-006 (0.5.0, unmerged PR #16) and CR-007 (0.6.0,
unmerged) land first; renumber at merge if the order changes. The
only contract change is `Case.photoIds` (required) and the documented
multi-photo behaviour of the existing upload endpoint.

## Interplay with CR-006 (photo resubmission, PR #16, unmerged)

Both changes drop the `photos.case_id` uniqueness and touch the same
crop-reporting code, so **merge order matters**:

- Recommended: merge CR-006 first, then rebase this branch. The
  migrations are compatible in either order (both drop
  `photos_case_id_key` with `IF EXISTS` and create
  `photos_case_created_idx` with `IF NOT EXISTS`), but the code
  conflicts in `crop.repository.ts` (CASE_SELECT photo aggregation,
  upload guards) and `crop.service.ts` (replay check).
- Semantics to settle at rebase: after CR-006, a clearer-photo
  replacement is a new photo row and the case is `photo_requested`.
  With this CR the 5-photo cap would count replacement history too,
  and "add photo" must not bypass the `photo_requested` rule (in
  other statuses CR-006 only allows the replacement, while CR-013
  allows adding up to the cap). The combined rule should be: adding
  photos is allowed up to the cap in any unanswered status, and a
  photo added while `photo_requested` counts as the resubmission
  (re-assessment + re-referral). That combined behaviour is **not**
  implemented here because this branch is based on `develop` without
  CR-006.

## Reason

Extension workers diagnose from views, not a single frame. Five photos
cover leaf/underside/plant/stem/context without turning upload cost
(mobile data) or storage unbounded.

## Impact

- Requirements: D10 from the remaining-features list.
- Interfaces: `Case.photoIds` is a new required field; clients that
  validate strictly must update. Upload 409 now means "already 5
  photos" instead of "already has a photo".
- Data: migration `202612291600_multiple_photos.sql` (CRLF) drops the
  one-photo uniqueness and adds a `(case_id, created_at)` index. No
  rows are rewritten. The cap is enforced in the service under the
  case row lock, not by a database constraint.
- Tests: backend unit tests cover accepting an additional photo
  (asset kept, `photoIds` grows) and refusing upload at the cap
  without touching storage. The cap/aggregation SQL and migration
  need the e2e suites against PostgreSQL, not run for this change.
  Mobile fake-repository tests cover multi-photo append, cap and
  grid data; Flutter was not run.
- Owners to review: Henok (crop-reporting, farmer features), Eyobed
  (expert-review `CaseViewDto`), Daniel (ai-assessment: first-photo
  rule).

## Evidence in Git

| Repository | Branch | What it contains |
| --- | --- | --- |
| adip-backend | `feature/multiple-photos` | Cap of 5, `photoIds`, newest `photoId`, AI on first photo, migration, contract 0.7.0, this CR |
| adip-mobile | `feature/multiple-photos` | `photoIds` model, photo grid + add-photo on case detail, fake support, en/am/om strings |

## Implementation status

On `feature/multiple-photos` in both repositories. Not merged.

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
