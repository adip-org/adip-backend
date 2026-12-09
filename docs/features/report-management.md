# Report Management

Owner: Robel (SCM); Eyobed (assessed SCD integration). Work in `src/backend/apps/report-management/` (adjust to actual workspace). Branch `feature/report-management` from latest develop. Dependencies: Requires auth, crop and review scoped queries; stateless aggregation. Data: No direct cross-schema reads. Read [contracts](../contracts/README.md), [security](../development/security.md), [database](../development/database.md).

## Implementation sequence
1. Agree filter DTO `from`, `to` (UTC inclusive/exclusive), `status` and current worker area scope.
2. Create typed adapters to authorized crop/review query APIs; do not query their tables.
3. Implement common filtered dataset pipeline and deterministic pagination; bound query size and export limits.
4. Aggregate pending/answered and average referral-to-reply seconds; null when none. Use same filters for all outputs.
5. Generate ExcelJS XLSX with matching rows, safe string cells (no executable formulas), correct MIME/download name.
6. Test other-woreda denial, UTC boundaries, empty dataset, counts and export rows; Eyobed contributes and explains actual integration code.

## Interfaces
GET /worker/reports/cases; /worker/reports/summary; /worker/reports/export (prefix `/v1`). Exact DTOs in draft OpenAPI; coordinate any changes before integration. Use controller/service/repository/domain/dto/adapters layers. Unit tests mock repository and adapters, not SQL driver; real HTTP/DB tests cover constraints. Run named Nest build, unit and relevant integration tests. Record actual commands/results, reviewed PR, CI IDs and mobile handoff.

## Acceptance
Matching scoped report data and export with known fixtures and real service tests; no Google Cloud dependency.

## Handoff checklist
- [ ] Contract and fixtures reviewed; DTO validation and response mapping.
- [ ] Migrations/seed/env documented; no secrets or unrelated files.
- [ ] Authorization, failure and idempotency cases tested.
- [ ] App run/build/test instructions and image build verified.
- [ ] Independent PR review, task/CI links, actual evidence and compatible client SHA.
