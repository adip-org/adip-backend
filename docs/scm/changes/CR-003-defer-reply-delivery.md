# CR-003 — Store the worker reply and defer notification delivery

| Field | Entry |
| --- | --- |
| CR ID | CR-003 |
| Date recorded | 14 December 2026 |
| Requester | Eyobed Demissie |
| Severity | Medium. The reply is saved. Farmers do not yet see it through notifications. |
| Affected repositories | `adip-backend`, `adip_mobile` |

## Change

The expert-review feature note says a reply is stored with its outbox event and then dispatched to crop reporting and notifications.

The current reply transaction stores the reply, marks the referral answered, and inserts one outbox row. It does not call the notifications service, and it does not project the reply back into the crop-reporting case. The notifications service has no delivery handler yet.

This request asks the CCB to accept that limit for this increment. Delivery remains required later. The outbox row is the record that delivery still has to run.

The reply actions in this increment are `advise` and `request_clearer_photo`. One reply is stored per referral.

## Reason

Notifications are not implemented. Sending the event now would fail the reply. Keeping the outbox row in the same transaction preserves the event until a later change delivers it.

## Impact

- Requirements: worker-reply delivery and the farmer inbox remain unmet.
- Interfaces: `GET /v1/internal/replies/{replyId}` is not added. Crop reporting cannot read the reply body through that route yet.
- Tests: the expert-review HTTP test checks that one reply and one outbox row are stored. It does not check delivery.
- Schedule: this stays on `feature/expert-review` until the CCB decides and the branch is reviewed.

## Evidence in Git

| Repository | Commit | What it contains |
| --- | --- | --- |
| adip-backend | `b571701` | Worker queue, detail, and one reply with an outbox row |
| adip_mobile | `48e2754` | Reply screen for advice or a clearer photo |

Both commits are on `feature/expert-review`. Neither is merged.

## Implementation status

Committed on `feature/expert-review` in both repositories. Not merged.

## Verification

Not recorded on this form.

## CCB decision

| Field | Entry |
| --- | --- |
| Decision | |
| Date | |
| Members present | |
| Conditions | |
