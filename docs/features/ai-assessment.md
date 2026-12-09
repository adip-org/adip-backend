# Ai Assessment

Owner: Daniel. Work in `src/backend/apps/ai-assessment/` (adjust to actual workspace). Branch `feature/ai-assessment` from latest develop. Dependencies: Requires crop authorized photo interface and external provider adapter. No client calls. Data: assessments unique attempt ID. Read [contracts](../contracts/README.md), [security](../development/security.md), [database](../development/database.md).

## Implementation sequence
1. Evaluate existing model/service: supported crops, license, input/output, latency, availability, cost, privacy, sample reproducibility. Record selection rationale and source.
2. Define provider interface and typed result (outcome, label, confidence nullable, reason); vendor SDK only in adapter.
3. Implement deterministic fake for tests; label it, disable in acceptance/release.
4. Implement real provider with bounded timeout, confidence policy and unsupported handling; no invented accuracy or model training.
5. Save attempt/result with unique attempt ID; retry returns prior result, failure maps to explicit outcome; no referral ownership here.
6. Test success/uncertain/unsupported/timeout, malformed response and real sample; give Henok result fixture and provider evidence.

## Interfaces
POST /internal/assessments (prefix `/v1`). Exact DTOs in draft OpenAPI; coordinate any changes before integration. Use controller/service/repository/domain/dto/adapters layers. Unit tests mock repository and adapters, not SQL driver; real HTTP/DB tests cover constraints. Run named Nest build, unit and relevant integration tests. Record actual commands/results, reviewed PR, CI IDs and mobile handoff.

## Acceptance
Real sample result and failure path demonstrated; crop owns referral; no keys in client.

## Handoff checklist
- [ ] Contract and fixtures reviewed; DTO validation and response mapping.
- [ ] Migrations/seed/env documented; no secrets or unrelated files.
- [ ] Authorization, failure and idempotency cases tested.
- [ ] App run/build/test instructions and image build verified.
- [ ] Independent PR review, task/CI links, actual evidence and compatible client SHA.
