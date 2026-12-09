# Authentication

Owner: Habib. Work in `src/backend/apps/auth/` (adjust to actual workspace). Branch `feature/auth` from latest develop. Dependencies: Auth → PostgreSQL; other services require JWT verification and trusted assignment lookup. Data: users, admin_areas, worker_assignments. Read [contracts](../contracts/README.md), [security](../development/security.md), [database](../development/database.md).

## Implementation sequence
1. Create migrations and seeds for A/B farmers and workers. Normalize and uniquely constrain phone; hash synthetic passwords.
2. Implement AuthRepository and typed identity/assignment queries; keep SQL in repository.
3. Implement login service, generic invalid credentials, rate limit, RS256 signing and 60m TTL; validate DTO.
4. Add JWT/role guards and current assignment lookup; `/me` and logout (204, no revocation).
5. Add response mapping, safe error codes and Swagger; coordinate common verifier with Daniel.
6. Give mobile team seed access privately, claim shape and fixture; test wrong password, expiry, wrong role and changed assignment.

## Interfaces
POST /auth/login/password; GET /me; POST /auth/logout; internal identity lookup (prefix `/v1`). Exact DTOs in draft OpenAPI; coordinate any changes before integration. Use controller/service/repository/domain/dto/adapters layers. Unit tests mock repository and adapters, not SQL driver; real HTTP/DB tests cover constraints. Run named Nest build, unit and relevant integration tests. Record actual commands/results, reviewed PR, CI IDs and mobile handoff.

## Acceptance
Two role logins, no credential leak, invalid/expired tokens rejected, assignment lookup trusted.

## Handoff checklist
- [ ] Contract and fixtures reviewed; DTO validation and response mapping.
- [ ] Migrations/seed/env documented; no secrets or unrelated files.
- [ ] Authorization, failure and idempotency cases tested.
- [ ] App run/build/test instructions and image build verified.
- [ ] Independent PR review, task/CI links, actual evidence and compatible client SHA.
