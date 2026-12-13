# Expert Review

Owner: Eyobed. Work in `src/backend/apps/expert-review/` (adjust to actual workspace). Branch `feature/expert-review` from latest develop. Dependencies: Requires auth assignments, crop case/photo query; provides referrals/replies and WorkerReplied event. Data: referrals, replies, outbox, mutation keys. Read [contracts](../contracts/README.md), [security](../development/security.md), [database](../development/database.md).

## Implementation sequence
1. Agree case snapshot and referral reason with Henok; event with Dureti. Create unique case referral and unique referral reply constraints.
2. Implement internal referral creation with trusted caller, stable case ID and current area; return existing record on identical replay.
3. Implement worker queue/detail scoped to assigned woredas; obtain case/photo through crop adapter, never direct DB access.
4. Implement reply DTO, role and assignment recheck, transaction locking referral, persist reply/state/outbox together; idempotent repeat.
5. Dispatch outbox to crop projection then notifications; separate delivery flags, timeout/backoff/lease recovery; preserve event ID.
6. Test unauthorized other woreda, duplicate referral/reply, rollback, outage/replay and correct notification. Integrate report queries and Flutter expert screens.

## Interfaces
GET /worker/referrals; GET /worker/referrals/{referralId}; POST /worker/referrals/{referralId}/reply; internal referral/reply query (prefix `/v1`). Exact DTOs in draft OpenAPI; coordinate any changes before integration. Use controller/service/repository/domain/dto/adapters layers. Unit tests mock repository and adapters, not SQL driver; real HTTP/DB tests cover constraints. Run named Nest build, unit and relevant integration tests. Record actual commands/results, reviewed PR, CI IDs and mobile handoff.

## Acceptance
Authorized reply persists once; case answered before notification delivery; retry evidence and report integration contribution.

## Handoff checklist
- [ ] Contract and fixtures reviewed; DTO validation and response mapping.
- [ ] Migrations/seed/env documented; no secrets or unrelated files.
- [ ] Authorization, failure and idempotency cases tested.
- [ ] App run/build/test instructions and image build verified.
- [ ] Independent PR review, task/CI links, actual evidence and compatible client SHA.
