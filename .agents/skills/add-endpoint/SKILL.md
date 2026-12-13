---
name: add-endpoint
description: Use when adding or changing any HTTP endpoint in a FarmWise NestJS service (public /v1 route or /internal route). Contract first, then DTO, controller, service, repository, guards, errors, idempotency and tests.
---

# Add an endpoint

Order: **contract → tests → DTO → repository → service → controller → check.**

## Step 0: The contract (never guess)

1. Find the operation in `docs/contracts/openapi.draft.yaml` (method, path, request DTO,
   response DTO, status codes, role, `Idempotency-Key`). Rules for all endpoints:
   `docs/contracts/README.md`.
2. Find the owning service in `AGENTS.md` §3. Work only inside `apps/<service>/`.
3. **Not in the contract, or you need to change it?** Stop. Agree the change with the service
   owner and the mobile team, update `openapi.draft.yaml` and its fixture in
   `docs/contracts/fixtures/`, bump the draft revision, all in the same PR. Never change it silently.

Write this table in your reply before coding:

| Item | Value |
|---|---|
| Service / owner | |
| Method + path | e.g. `GET /v1/cases/{caseId}` |
| Who may call | farmer / extension_worker / internal caller(s) |
| Ownership rule | e.g. "farmer owns the case", "worker assigned to the case's woreda" |
| Request DTO / Response DTO | |
| Idempotent? | yes (needs `Idempotency-Key`) / no |
| Errors | 400, 401, 403, 404, 409, … |

## Step 1: Tests first (they must fail)

- `apps/<service>/src/<feature>/<feature>.service.spec.ts`: unit tests with the repository
  and adapters **mocked**. Cover: success, not found, not yours (→ not-found error),
  state rule violations, idempotent replay, conflicting replay.
- `apps/<service>/test/<feature>.e2e-spec.ts`: Supertest HTTP tests: valid request → status +
  body shape; invalid body → 400 with `fieldErrors`; no token → 401; wrong role → 403;
  other user's resource → 404.
- Use the fixture UUIDs (farmer-a `00000000-0000-4000-8000-000000000001`, …) from
  `docs/contracts/README.md`.

Run them and **see them fail**.

## Step 2: DTOs (`dto/`)

```ts
export class CaseInputDto {
  @IsUUID('4') cropId!: string;
  @IsUUID('4') woredaId!: string;
  @IsString() @Length(1, 2000) symptoms!: string;
}
```

- Field names exactly as the contract (camelCase). Nullable = `| null` and `@IsOptional()` only
  where the contract says optional.
- Response DTOs are separate classes; map from domain objects, never return DB rows.
- Add `@ApiProperty` (Swagger) so Swagger matches the contract.

## Step 3: Repository (only if the service owns the data)

- Plain SQL with `$1, $2…` placeholders. **Never** put input into the SQL string.
- Only your own schema (`crop_reporting.cases`, not `auth.users`).
- Map snake_case rows → camelCase domain objects inside the repository.
- For transactions, accept a `PoolClient` so several repository calls share one transaction.
- New table or column? Do the `add-migration` skill first.

## Step 4: Service

- Business rules and state transitions here (see `docs/contracts/README.md` "State and retries").
  Status never goes backwards (`referred`/`answered` never regress).
- Ownership check here **or** in a guard, but always, with the user ID from the verified token,
  never from the request body.
- Throw typed domain errors (`NotFoundError`, `ConflictError`, …) that the shared error filter
  turns into the envelope.
- **Idempotent POST:** in one transaction, insert into `mutation_keys (actor_id, route, key,
  request_hash)` (unique). If it already exists: same hash → return the stored response;
  different hash → 409.
- Calling another service? Do the `connect-service` skill. Never during an open transaction.

## Step 5: Controller

```ts
@Controller('cases')                    // global prefix adds /v1
@UseGuards(JwtAuthGuard, RolesGuard)
export class CasesController {
  @Get(':caseId')
  @Roles('farmer')
  get(@Param('caseId', new ParseUUIDPipe({ version: '4' })) caseId: string, @CurrentUser() user: AuthUser) {
    return this.cases.getOwnCase(user.id, caseId);
  }
}
```

- No SQL, no business logic. Guards, pipes, DTOs, Swagger decorators only.
- Internal routes: path starts with `internal/`, use the service-token guard (+ caller allowlist)
  instead of the JWT guard. Clients must never be able to call them.

## Step 6: Check

```bash
npm run lint
npx nest build <service>
npm test
npm run test:e2e
```

Then call the endpoint once by hand on its service port
(`curl -i http://127.0.0.1:<port>/v1/...`) and compare the response with the contract.

## Done checklist (copy into the PR)

- [ ] Matches `openapi.draft.yaml` exactly (or the contract change is in this PR, agreed with the owner and mobile)
- [ ] 401 / 403 / 404-not-yours / 400 / 409 tested
- [ ] No SQL outside the repository; no input in SQL strings; own schema only
- [ ] Idempotency (if required) tested for replay and conflict
- [ ] No secrets or personal data in logs
- [ ] Lint, build, unit and e2e tests pass (paste output)
