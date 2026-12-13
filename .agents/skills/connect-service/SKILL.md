---
name: connect-service
description: Use when one FarmWise service must call another (internal HTTP), or when producing or consuming the WorkerReplied event through the outbox. Covers typed adapters, service tokens, caller allowlists, timeouts, retries, outbox and idempotent receivers.
---

# Connect two services

Background: `docs/contracts/README.md` ("Event delivery"), `docs/development/security.md`
(internal APIs), `docs/development/database.md` (jobs and outbox), spec v0.4 §11.4 and §11.10.

## Allowed calls (anything else needs review)

| Caller | May call |
|---|---|
| crop-reporting | ai-assessment `POST /internal/assessments`; expert-review `POST /internal/referrals`, `GET /internal/replies/{id}` |
| ai-assessment | crop-reporting `GET /internal/cases/{caseId}/photos/{photoId}` (with `attemptId`) |
| expert-review | crop-reporting `GET /internal/cases/{caseId}`, photo; `POST /internal/events/worker-replied` on crop-reporting **then** notifications |
| report-management | crop-reporting `GET /internal/cases` (`actorId` required) |
| any protected service | auth `GET /internal/users/{userId}` |

Services call each other **directly by Docker name** (`http://crop-reporting:3002/v1`).
Internal routes are never part of the client contract; each receiver still checks the service token.

## A. Calling another service (request/response)

1. **Adapter** in the caller: `apps/<caller>/src/<feature>/adapters/<target>.adapter.ts`.
   - One typed method per operation, returning a domain type (not the raw response).
   - Base URL from validated config (`CROP_URL`, `REVIEW_URL`, … see README §5).
   - Header `X-Service-Token: <this caller's own secret>` from config. Never forward a user's JWT as
     a service credential; pass the verified user ID as `actorId` only where the table says so.
   - Timeout on every call (10 s for AI, 5 s otherwise unless the spec says different).
   - Map failures: timeout / 5xx / network → `DependencyUnavailableError`; 404 → not found; 409 → conflict.
2. **Receiver** (target service): an `internal/...` controller using the service-token guard,
   which checks the token with a constant-time compare **and** that this caller is allowed this route.
   Validate the body with DTOs like any public route.
3. **Never call another service while a database transaction is open.** Commit first.
4. **Tests:** mock the adapter in the caller's service tests (success, timeout, 409);
   HTTP-test the receiver: no token → 401, wrong caller → 403, valid → 2xx.

## B. Reliable side effects (job / outbox pattern)

Use this when work must survive a crash: AI assessment jobs, referral creation, WorkerReplied delivery.

1. In the **same transaction** as the business change, insert a row in your `jobs` / `outbox` table
   with a stable ID (`attempt_id` / `event_id`), `state`, `attempts`, `next_at`.
2. A dispatcher loop claims due rows in a **short** transaction:
   `SELECT … FOR UPDATE SKIP LOCKED LIMIT n`, sets `lease_until`, commits.
3. Calls the other service **after** the commit, with the **same ID** every retry.
4. Success → mark delivered. Failure → `attempts + 1`, `next_at` = capped backoff, keep `last_error_code`.
   Expired leases are picked up again. Never delete a failed row silently.

## C. WorkerReplied (expert-review → crop-reporting → notifications)

Payload (no message text, no personal data):
```json
{ "eventId": "uuid", "caseId": "uuid", "replyId": "uuid", "recipientId": "uuid", "occurredAt": "2026-12-09T07:05:00Z" }
```

- **Producer (expert-review):** reply + outbox row in one transaction. Deliver to crop-reporting first.
  Only after crop-reporting returns 204, deliver the same `eventId` to notifications.
  Track each destination separately (`crop_delivered_at`, `notification_delivered_at`).
- **Consumers:** insert using the `event_id` unique constraint, then return 204.
  Same event again → 204, no duplicate. Same `eventId` with a different payload → 409.
  crop-reporting fetches the reply text through `GET /internal/replies/{replyId}`.
- Tests: deliver the same event twice → one row; consumer down → producer retries later with the same ID;
  notifications never receives an event before crop-reporting acknowledged it.

## Done checklist

- [ ] Call is in the allowed table (or reviewed and added to it)
- [ ] Typed adapter, config URL, own service token, timeout, error mapping
- [ ] Receiver checks token + caller allowlist; DTO-validated
- [ ] No HTTP inside an open transaction; outbox/job row written with the business change
- [ ] Replay and outage tests pass (paste output)
