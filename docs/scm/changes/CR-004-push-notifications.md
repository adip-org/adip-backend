# CR-004 — Deliver expert replies as OS-level push notifications (FCM)

| Field | Entry |
| --- | --- |
| CR ID | CR-004 |
| Date recorded | 29 December 2026 |
| Requester | Eyobed Demissie |
| Implemented by | Habib Elias |
| Severity | Medium. Farmers only see a reply when they open the app; a push reaches them with the app closed. |
| Affected repositories | `adip-backend` (notifications), `adip_mobile` (notifications, auth) |

## Change

The v1 scope lists push notifications as out of scope (mobile `docs/PRODUCT.md`, mobile `AGENTS.md`, `docs/features/notifications.md`). This request brings **push only** into scope. SMS, email and OTP stay out of scope.

- Backend: new table `notifications.device_tokens`; `PUT /v1/notifications/device-tokens` and `DELETE /v1/notifications/device-tokens/{token}` (farmer only); a `PushSender` port with an FCM adapter (`firebase-admin`) and a no-op adapter used when no service account is configured. After `POST /v1/internal/events/worker-replied` stores the inbox row, the service sends one push to the farmer's devices (best effort, never undoes the inbox row, no second push for a retried event) and deletes tokens FCM reports as unregistered.
- Mobile: `firebase_messaging` and `flutter_local_notifications`; a `PushNotificationService` with a no-op version under `USE_MOCKS=true`; Android `POST_NOTIFICATIONS` and an `expert_replies` channel; the token is registered after farmer sign-in and on refresh, and removed on sign-out, 401 session expiry and account switch. Foreground pushes show a local banner and refresh the inbox and badge; a tap opens `/cases/{caseId}`.
- Contract: `openapi.draft.yaml` 0.3.0 → 0.4.0.

## Privacy rules

- A push carries only generic text ("Expert replied" / "Your crop report has a reply.") and `{caseId, notificationId}`. Never symptoms, advice text, phone numbers or photos.
- A token moves to the account that registered it last, and the app deletes it on sign-out, so a shared phone never receives the previous user's pushes.
- Logs carry FCM error codes only: no tokens, credentials or message bodies.
- The Firebase service account (`FCM_SERVICE_ACCOUNT_FILE` / `FCM_SERVICE_ACCOUNT_JSON`) and the app's `google-services.json` stay out of Git.

## Reason

A one-time reply is easy to miss if the farmer must open the app to check. Push is the expected way to learn that an expert answered.

## Impact

- Requirements: adds OS push for expert replies. The in-app inbox (F05) is unchanged and stays the source of truth.
- Interfaces: two farmer endpoints in notifications; no change to the internal event.
- Data: one new table; tokens are deleted when unregistered, on sign-out, or when FCM rejects them.
- Dependencies: `firebase-admin` (backend); `firebase_core`, `firebase_messaging`, `flutter_local_notifications` (mobile). Package additions need the dependency owner's OK (Henok for `pubspec.yaml`).
- Operations: a Firebase project is needed for real delivery. Without credentials both sides run with push turned off.
- Tests: unit and HTTP tests for token registration/removal, cross-user reassignment, post-commit dispatch, invalid-token cleanup; Flutter tests for the token lifecycle, sign-out cleanup and mock mode.

## Implementation status

On `feature/push-notifications` in both repositories. Not merged.

## Verification

Recorded in the pull requests.

## CCB decision

| Field | Entry |
| --- | --- |
| Decision | |
| Date | |
| Members present | |
| Conditions | |
