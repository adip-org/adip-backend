# CR-002 — Accept expert review without an AI assessment

| Field | Entry |
| --- | --- |
| CR ID | CR-002 |
| Date recorded | 14 December 2026 |
| Requester | Henok Dagne for crop reporting; Eyobed Demissie for expert review |
| Severity | High. The 12 December working-release gate expected a real AI path as well as referral. |
| Affected repositories | `adip-backend`, `adip_mobile` |

## Change

The planned 12 December release included an integrated AI assessment and a referral path. The AI assessment service is not integrated.

Crop reporting already stores a farmer request for manual review. Expert review creates one referral for that case and does not call the AI service. A missing assessment does not block the queue.

This request asks the CCB to accept that path for the current increment: a manual referral is enough to enqueue expert review while AI assessment remains unfinished.

## Reason

Expert review cannot wait on the AI service if the referral queue is to be built and reviewed in this window. The code already follows that path.

## Impact

- Requirements: the product still describes preliminary AI assessment. This request does not remove that requirement. It allows the referral queue to proceed without it.
- Interfaces: crop reporting calls `POST /v1/internal/referrals`. No AI route is added.
- Tests: crop reporting covers the pending referral when expert review does not accept it. Expert review covers one referral per case. An end-to-end run with the AI service was not added.
- Schedule: crop reporting is merged. Expert review remains on `feature/expert-review`.

## Evidence in Git

| Repository | Commit | What it contains |
| --- | --- | --- |
| adip-backend | `a3829d1`, `83778b6` | Crop reporting cases, photos, and manual referral |
| adip-backend | `1a1c5b0` | Merge of pull request #2 into `develop` |
| adip-backend | `572cf28`, `e0b2e0c`, `b571701` | Expert-review schema, referral intake, queue, and reply. Not merged |
| adip_mobile | `61ca470`, `40bd4e2`, `921a40c` | Farmer reporting, including the manual referral request |
| adip_mobile | `185398a` | Merge of pull request #4 into `develop` |
| adip_mobile | `de7be9a`, `48e2754` | Expert home, queue, and reply. Not merged |

## Implementation status

The crop-reporting half is on `develop`. The expert-review half is committed on `feature/expert-review` and is not merged.

## Verification

Not recorded on this form.

## CCB decision

| Field | Entry |
| --- | --- |
| Decision | |
| Date | |
| Members present | |
| Conditions | |
