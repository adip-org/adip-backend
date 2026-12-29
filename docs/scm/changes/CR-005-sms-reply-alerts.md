# CR-005 — SMS alert for expert replies when push cannot reach the farmer (AfroMessage)

| Field | Entry |
| --- | --- |
| CR ID | CR-005 |
| Date recorded | 29 December 2026 |
| Requester | Eyobed Demissie (team decision: AfroMessage, API key) |
| Implemented by | Habib Elias |
| Severity | Medium. Farmers on basic phones, or who never signed in on a smartphone, get no push. |
| Affected repositories | `adip-backend` (notifications, auth) |

## Change

The v1 scope lists SMS as out of scope. This request brings in **one SMS alert per expert reply**, sent only when OS push (CR-004) did not reach any device. OTP, marketing and other SMS stay out of scope.

- `notifications`: an `SmsSender` port with an AfroMessage adapter (`POST https://api.afromessage.com/api/send`, `Authorization: Bearer <API key>`, JSON `{to, message, from?, sender?}`, success when `acknowledge` is `"success"`) and a no-op adapter used when no key is set.
- After `POST /v1/internal/events/worker-replied` stores the inbox row, the dispatcher tries push first. If push is off, the farmer has no registered device, every token is dead, or FCM fails, it sends one SMS. A retried event sends nothing again (the existing dedup).
- `auth`: `GET /v1/internal/users/{userId}/sms-contact` returns `{phone}` for an active farmer only, and only to the `notifications` caller. The public `/me` and `GET /internal/users/{id}` are unchanged and still never expose phone numbers.

## Privacy rules

- The SMS text is fixed and generic: "FarmWise: An expert replied to your crop report. Open the FarmWise app to read it." No case id, symptoms, advice, link or photo.
- Phone numbers and message text are never logged; failures log a short code (`network`, `rejected`, `http_500`, …).
- `AFROMESSAGE_API_KEY` lives only in `.env` (see `.env.example`), never in Git.

## Reason

Push needs the app on a smartphone with a registered device. SMS reaches every farmer phone in Ethiopia and is the expected fallback.

## Impact

- Interfaces: one internal auth route (notifications only). No client-facing change.
- Cost: one SMS per reply for farmers without a working push device.
- Operations: set `AFROMESSAGE_API_KEY` (and `AFROMESSAGE_IDENTIFIER_ID` / `AFROMESSAGE_SENDER_NAME` if the account uses them). Without a key SMS is off.
- Verification gap: the AfroMessage request shape was taken from the provider's public client SDK because the developer page renders client-side. Confirm it against the dashboard documentation and a live test message before release.
- Tests: unit tests for the adapter (request shape, Bearer key, error mapping) and the push-then-SMS decision; HTTP tests for the auth route's caller allowlist and farmer-only rule.

## Implementation status

On `feature/push-notifications` in `adip-backend`. Not merged.

## Verification

Recorded in the pull request.

## CCB decision

| Field | Entry |
| --- | --- |
| Decision | |
| Date | |
| Members present | |
| Conditions | |
