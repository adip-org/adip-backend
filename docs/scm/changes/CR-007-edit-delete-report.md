# CR-007 — Edit / delete a submitted report before a worker opens it

| Field | Entry |
| --- | --- |
| CR ID | CR-007 |
| Date recorded | 29 December 2026 |
| Requester | Eyobed Demissie (remaining-features list, item D3) |
| Severity | Medium. A farmer who mistypes symptoms or reports the wrong crop currently cannot fix or withdraw the report; `PATCH /cases/{caseId}` existed but had no status rule at all, and there was no delete route. |
| Affected repositories | `adip-backend`, `adip-mobile` |

## Change

Rule: the farmer may edit a report (symptoms, and the existing
crop/woreda fields) or delete it **only before an extension worker
opens its referral**, and never after a worker reply.

- Expert-review stamps `opened_at`/`opened_by` the first time a worker
  opens the referral detail (`GET /worker/referrals/{id}`; the queue
  list does not stamp). Replying also stamps it.
- `PATCH`/`PUT /cases/{caseId}` now enforce the rule: answered cases
  conflict locally, referred cases check the referral state in
  expert-review (`GET /internal/referrals/case/{caseId}`) and return
  409 once opened. Before this change any field could be changed in
  any status, including after a reply.
- New `DELETE /cases/{caseId}` (farmer, 204): expert-review first
  cancels the referral atomically
  (`POST /internal/referrals/case/{caseId}/cancel` — only lands while
  open and unopened, 409 otherwise, idempotent when none/already
  cancelled), then crop-reporting soft-deletes the case
  (`deleted_at`), fails its queued assessment/referral jobs and removes
  its photo assets best-effort. The case disappears from farmer lists,
  worker queue/detail, internal case/photo reads and reports.
- Cancelled referrals leave the worker queue and cannot be answered
  (409). A reply projection or assessment completing after a delete is
  dropped, never resurrecting or referring the case.
- Mobile case detail shows Edit description / Delete report while the
  case is unanswered; the server 409 (worker opened it meanwhile) is
  shown as a plain-language message and the case refreshes.

Contract: `docs/contracts/openapi.draft.yaml` 0.4.0 → 0.6.0 (0.5.0 is
claimed by the unmerged CR-006 photo-resubmission PR #16; renumber at
merge if the order changes). Adds PATCH (previously undocumented) and
DELETE on `/cases/{caseId}`, the two internal referral routes, and the
`CaseUpdate`/`ReferralState` schemas.

## Reason

Farmers make mistakes in the field; forcing a duplicate report wastes
worker time and leaves wrong symptoms in front of the expert. The
opened-referral boundary protects work a worker has already started.

## Impact

- Requirements: D3 from the remaining-features list. Account deletion /
  data export (D13) is not included; this is one report at a time.
- Interfaces: new DELETE + internal routes; PATCH/PUT gain a 409 case.
  Clients must handle the 409.
- Data: migration `202612291500_edit_delete_report.sql` (CRLF) adds
  `cases.deleted_at`, `referrals.opened_at/opened_by` and the
  `cancelled` referral status. No rows are rewritten. Soft-deleted
  rows and their photo rows remain in the database (assets removed);
  a retention/purge policy is a separate decision.
- Known races, accepted: a worker opening the referral between the
  edit check and the write sees the edited symptoms (delete is atomic
  via cancel); a referral job already leased when the farmer deletes
  can still create a referral afterwards — it is invisible because the
  case reads 404 and the queue skips it, but the row remains `open`.
- Tests: backend unit tests cover edit allowed/blocked, delete order
  (cancel before delete) and abort on opened, worker-open stamping,
  and referral state/cancel passthrough. Database behaviour
  (migration, atomic cancel, soft-delete filtering) needs the e2e
  suites against PostgreSQL, not run for this change. Mobile fake
  repository tests cover edit/delete; Flutter was not run.
- Owners to review: Henok (crop-reporting, farmer features), Eyobed
  (expert-review).

## Evidence in Git

| Repository | Branch | What it contains |
| --- | --- | --- |
| adip-backend | `feature/edit-delete-report` | Edit rule, DELETE, referral opened/cancelled, internal routes, migration, contract 0.6.0, this CR |
| adip-mobile | `feature/edit-delete-report` | Edit/delete actions on case detail, repository + fake support, en/am/om strings |

## Implementation status

On `feature/edit-delete-report` in both repositories. Not merged.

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
