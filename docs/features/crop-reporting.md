# Crop Reporting

Owner: Henok. Work in `src/backend/apps/crop-reporting/` (adjust to actual workspace). Branch `feature/crop-reporting` from latest develop. Dependencies: Requires auth, AI and review; provides case/photo and scoped reporting queries. Data: crops, cases, photos, jobs, mutation keys. Read [contracts](../contracts/README.md), [security](../development/security.md), [database](../development/database.md).

## Implementation sequence
1. Define case state/domain and migrations, reference data, case owner/woreda constraints.
2. Implement PUT case UUID, normalized payload conflict check, GET list/detail; only farmer owns case.
3. Validate photo multipart field `photo`, signature, decode, 5 MiB/1600px; protected storage/read; atomically record metadata and durable job.
4. Implement assessment worker with stable attempt ID; invoke typed AI adapter outside transaction. Persist snapshot and monotonic transition.
5. Implement automatic and manual referral via review adapter; stable case key, retry pending work; no duplicate referral.
6. Implement internal scoped case/photo queries and reply projection; ensure current assignment/ownership. Coordinate mobile history and pending states.

## Interfaces
GET /admin-areas, /crops, /cases; PUT/GET /cases/{caseId}; POST /cases/{caseId}/photos, /cases/{caseId}/refer; protected photo GET (prefix `/v1`). Exact DTOs in draft OpenAPI; coordinate any changes before integration. Use controller/service/repository/domain/dto/adapters layers. Unit tests mock repository and adapters, not SQL driver; real HTTP/DB tests cover constraints. Run named Nest build, unit and relevant integration tests. Record actual commands/results, reviewed PR, CI IDs and mobile handoff.

## Acceptance
Saved case survives AI failure; retry identical upload/case/referral does not duplicate; cross-owner denied; real integration.

## Handoff checklist
- [ ] Contract and fixtures reviewed; DTO validation and response mapping.
- [ ] Migrations/seed/env documented; no secrets or unrelated files.
- [ ] Authorization, failure and idempotency cases tested.
- [ ] App run/build/test instructions and image build verified.
- [ ] Independent PR review, task/CI links, actual evidence and compatible client SHA.
