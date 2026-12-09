# Notifications

Owner: Dureti. Work in `src/backend/apps/notifications/` (adjust to actual workspace). Branch `feature/notifications` from latest develop. Dependencies: Requires trusted review outbox event and auth; provides farmer inbox. Data: notifications unique eventId. Read [contracts](../contracts/README.md), [security](../development/security.md), [database](../development/database.md).

## Implementation sequence
1. Review WorkerReplied payload and sender authentication; validate UUIDs and occurredAt.
2. Create schema with unique eventId and recipient index; write repository insert/dedupe atomically.
3. Implement internal event endpoint; 204 only after durable commit or identical replay; mismatched payload conflict.
4. Implement farmer inbox list and mark read with owner checks; repeat read does not change first read timestamp.
5. Return caseId and readAt for Flutter deep link, unread count if paginated; no push/SMS/email.
6. Test replay, wrong caller, recipient isolation, read behavior and end-to-end crop projection-before-notification.

## Interfaces
POST /internal/events/worker-replied; GET /notifications; POST /notifications/{notificationId}/read (prefix `/v1`). Exact DTOs in draft OpenAPI; coordinate any changes before integration. Use controller/service/repository/domain/dto/adapters layers. Unit tests mock repository and adapters, not SQL driver; real HTTP/DB tests cover constraints. Run named Nest build, unit and relevant integration tests. Record actual commands/results, reviewed PR, CI IDs and mobile handoff.

## Acceptance
Exactly one stored notification per event, correct recipient/link, successful replay and ownership denial.

## Handoff checklist
- [ ] Contract and fixtures reviewed; DTO validation and response mapping.
- [ ] Migrations/seed/env documented; no secrets or unrelated files.
- [ ] Authorization, failure and idempotency cases tested.
- [ ] App run/build/test instructions and image build verified.
- [ ] Independent PR review, task/CI links, actual evidence and compatible client SHA.
