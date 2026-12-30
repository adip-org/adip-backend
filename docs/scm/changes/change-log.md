# Change log

Draft record for the 13–15 December 2026 change-request window. These forms describe changes already present in the repositories. They do not record a CCB decision.

| ID | Date recorded | Title | Requester | Implementation | CCB decision |
| --- | --- | --- | --- | --- | --- |
| CR-001 | 14 December 2026 | Allow farmer and extension-worker self-registration | Habib Elias | Merged to `develop` in both repositories | Not recorded |
| CR-002 | 14 December 2026 | Accept expert review without an AI assessment | Henok Dagne (crop reporting); Eyobed Demissie (expert review) | Crop reporting is on `develop`. Expert review is on `feature/expert-review` and is not merged | Not recorded |
| CR-003 | 14 December 2026 | Store the worker reply and defer notification delivery | Eyobed Demissie | On `feature/expert-review` in both repositories; not merged | Not recorded |
| CR-004 | 29 December 2026 | Deliver expert replies as OS-level push notifications (FCM) | Eyobed Demissie | On `feature/push-notifications` in both repositories; not merged | Not recorded |
| CR-005 | 29 December 2026 | SMS alert for expert replies when push cannot reach the farmer (AfroMessage) | Eyobed Demissie | On `feature/push-notifications` in `adip-backend`; not merged | Not recorded |
| CR-007 | 29 December 2026 | Edit / delete a submitted report before a worker opens the referral | Eyobed Demissie | Merged to `develop` in `adip-backend`; mobile on `feature/edit-delete-report`, not merged | Not recorded |
| CR-009 | 29 December 2026 | E03 correct the AI assessment in the worker reply | Eyobed Demissie (remaining-features list, item D6) | On `feature/correct-ai-assessment` in both repositories; not merged | Not recorded |
| CR-010 | 29 December 2026 | Forgot/reset password with SMS one-time code (AfroMessage) | Eyobed Demissie (remaining-features list, item D7) | On `feature/password-reset-otp` in both repositories; not merged | Not recorded |
| CR-011 | 29 December 2026 | Approve or reject pending extension workers (internal office endpoints) | Eyobed Demissie | On `feature/worker-approval` in `adip-backend`; not merged | Not recorded |
| CR-012 | 29 December 2026 | Case-scoped farmer ↔ extension-worker chat (spec only; chat stays out of scope until CCB approves) | Eyobed Demissie (remaining-features list, item D9) | Spec merged to `develop` in `adip-backend`; not implemented | Not recorded |
| CR-013 | 29 December 2026 | Multiple photos per case (maximum 5) | Eyobed Demissie | On `feature/multiple-photos` in both repositories; not merged | Not recorded |
| CR-014 | 29 December 2026 | Alerts beyond SMS: confirm push/SMS channels and gaps, e-mail rejected, WhatsApp deferred (spec only) | Eyobed Demissie (remaining-features list, item D12) | Spec merged to `develop` in `adip-backend`; no new channel implemented | Not recorded |
| CR-015 | 29 December 2026 | Account data export (auth slice) and account-deletion design | Eyobed Demissie | On `feature/account-deletion-export` in `adip-backend`; not merged | Not recorded |

The forms are `CR-001-self-registration.md`, `CR-002-review-without-ai.md`, `CR-003-defer-reply-delivery.md`, `CR-004-push-notifications.md`, `CR-005-sms-reply-alerts.md`, `CR-007-edit-delete-report.md`, `CR-009-correct-ai-assessment.md`, `CR-010-password-reset-otp.md`, `CR-011-worker-approval.md`, `CR-012-case-chat.md`, `CR-013-multiple-photos.md`, `CR-014-alerts-beyond-sms.md`, and `CR-015-account-deletion-export.md`.
