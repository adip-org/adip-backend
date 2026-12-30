# CR-009 — E03 correct the AI assessment in the worker reply

| Field | Entry |
| --- | --- |
| CR ID | CR-009 |
| Date recorded | 29 December 2026 |
| Requester | Eyobed Demissie (remaining-features list, item D6) |
| Severity | Medium. The E03 design (`E03-correct.dc.html`, `E03-corrected.dc.html`) was out of v1 scope; the worker could not record that the preliminary AI label was wrong. |
| Affected repositories | `adip-backend`, `adip-mobile` |

## Change

The worker reply (`POST /worker/referrals/{referralId}/reply`) gains three
optional fields, following the E03-correct design:

- `correctionVerdict`: `correct` | `partly_correct` | `incorrect` — is the
  preliminary AI label right?
- `correctedLabel`: the correct issue, required for `partly_correct` /
  `incorrect`, rejected for `correct`, and rejected without a verdict.
  Free text for now: the design says "choose from the approved list", but
  no approved label list exists in either repo yet; a list can replace the
  free text without a contract break (same field).
- `correctionNote`: optional internal note for the project team. Stored on
  the reply row only; never returned in `Reply`, never projected to the
  case, never shown to the farmer (per the design).

`Reply` gains `correctionVerdict` and `correctedLabel` (both nullable).
The existing worker-replied projection stores the whole reply as the case
`reply_snapshot`, so the correction reaches the farmer's case with no new
endpoint and the preliminary `assessment_snapshot` is kept untouched: the
mobile case detail shows the corrected label in the expert reply card and
keeps the preliminary AI result below it, labelled as earlier/preliminary.
The E03 reply screen adds the verdict choice, corrected-label field and
internal-note field to the reply form. This slice folds the correction
into the reply (one save) rather than the design's separate
save-correction-then-reply flow with edit; that is a deliberate, smaller
first step and is flagged for Eyobed's review.

Contract: `docs/contracts/openapi.draft.yaml` 0.4.0 → 0.8.0 (0.5.0–0.7.0
are taken by parallel unmerged slices; renumber on merge if needed).
`ReplyInput`/`Reply` only; no new endpoint.

## Reason

Without a correction, a wrong preliminary label stays the only structured
result on the case, the farmer cannot tell which label to trust, and the
project team gets no labelled feedback to improve the AI assessment.

## Impact

- Requirements: D6 from the remaining-features list (Section 2, excluded
  from v1, hence this CR).
- Interfaces: additive optional request fields; `Reply` gains two nullable
  fields. Old clients ignore them; old reply snapshots without the fields
  parse as no correction in mobile.
- Data: migration `202612290200_expert_review_reply_correction.sql` adds
  three nullable columns plus checks on `expert_review.replies`. No rows
  rewritten. The idempotency request hash now includes the correction
  fields, so reusing a key with a different correction conflicts.
- Tests: backend unit tests cover the correction validation rules and
  hash sensitivity; mobile tests cover the fake repository round-trip and
  the E03 form. Database-backed behaviour (migration, projection) needs
  the e2e suites against PostgreSQL, which were not run for this change.
- Owners to review: Eyobed (expert-review, E03), Henok (crop-reporting
  DTO, farmer case detail), Daniel (AI assessment display).

## Evidence in Git

| Repository | Branch | What it contains |
| --- | --- | --- |
| adip-backend | `feature/correct-ai-assessment` | Reply correction fields + validation, storage, migration, contract 0.8.0, this CR |
| adip-mobile | `feature/correct-ai-assessment` | E03 correction form, corrected-vs-preliminary display, fake support, en/am/om strings |

## CCB decision

| Decision | Date | Decided by |
| --- | --- | --- |
|  |  |  |
