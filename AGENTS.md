# AGENTS.md: FarmWise backend (adip-backend)

**Every AI assistant and every person must read this whole file before changing anything.**
It is short on purpose. If anything else disagrees with this file, this file wins.

FarmWise backend = **six NestJS services** in one workspace, one PostgreSQL database
(one schema per service). Clients call the five public services on their own ports;
`ai-assessment` is internal only. The mobile app is the separate `adip-org/adip-mobile` repo.

AI tools help you learn and review. You must understand and be able to explain the code
you submit, and record AI assistance as the course requires. Never create fake tests,
commits, approvals, CR numbers or evidence.

---

## 1. Do every task in this order

1. **Read this file.**
2. **Find your task in the table in section 2.** Open that skill's `SKILL.md` and follow it step by step.
3. **Building something new or changing behaviour?** First follow
   `.agents/skills/superpowers/brainstorming/SKILL.md`, then
   `.agents/skills/superpowers/writing-plans/SKILL.md`.
   Skip this only when the task is tiny and fully specified.
4. **Write the test first:** `.agents/skills/superpowers/test-driven-development/SKILL.md`.
5. **Something broken?** Follow `.agents/skills/superpowers/systematic-debugging/SKILL.md`. Do not guess fixes.
6. **Before you say "done":** run every command in section 6 and follow
   `.agents/skills/superpowers/verification-before-completion/SKILL.md`.
7. **Commit and open a pull request:** `.agents/skills/commit-and-pr/SKILL.md`.

If your tool cannot open files by itself, ask the person to paste the skill file to you.

---

## 2. Which skill to use

| Your task | Skill to open |
|---|---|
| Add or change an **HTTP endpoint** (public or internal) | `.agents/skills/add-endpoint/SKILL.md` |
| Add or change a **table, column, index or seed data** | `.agents/skills/add-migration/SKILL.md` |
| One service must **call another service**, or send/receive the **WorkerReplied** event | `.agents/skills/connect-service/SKILL.md` |
| **Commit, push, open a PR** | `.agents/skills/commit-and-pr/SKILL.md` |
| Plan a new feature | `superpowers/brainstorming` → `superpowers/writing-plans` |
| Fix a bug or failing test | `superpowers/systematic-debugging` |
| Review code / answer review comments | `superpowers/requesting-code-review` / `superpowers/receiving-code-review` |

Superpowers skills are in `.agents/skills/superpowers/` (see its `README.md`).

---

## 3. Project facts

| Thing | Value |
|---|---|
| Workspace root | **the repository root** (where `package.json` is). Docs that say `src/backend/` mean the root. |
| Stack | Node 24 LTS, NestJS 11, strict TypeScript, `pg` with plain SQL (no Prisma/TypeORM), PostgreSQL 17, Jest + Supertest |
| API prefix | `/v1` on every service (not `/api/v1`). Health is `/health` (outside `/v1`). |
| Contract | `docs/contracts/openapi.draft.yaml` (REST), `docs/contracts/asyncapi.draft.yaml` (event), `docs/contracts/README.md` (rules) |

### The six services

| App (`apps/<name>/`) | Port | Owner | DB schema | Public paths (after `/v1`) |
|---|---|---|---|---|
| `auth` | 3001 | Habib | `auth` | `/auth/*`, `/me` |
| `crop-reporting` | 3002 | Henok | `crop_reporting` | `/cases*`, `/crops`, `/admin-areas` |
| `ai-assessment` | 3003 | Daniel | `ai_assessment` | **none: internal only** |
| `expert-review` | 3004 | Eyobed | `expert_review` | `/worker/referrals*` |
| `notifications` | 3005 | Dureti | `notifications` | `/notifications*` |
| `report-management` | 3006 | Robel + Eyobed | none (stateless) | `/worker/reports*` |

Shared code: `libs/common/` (JWT verifier, error filter, HTTP helpers, shared DTOs). Owned by
Daniel; changes need a coordinated PR. Migrations: `database/migrations/`, seeds: `database/seeds/`.

> **Status:** the six-app workspace exists (`apps/*`, `libs/common`). `auth` is implemented;
> the other five are skeletons (config, token verification, `/health`) for their owners to fill.
> `libs/common` gives every service: `bootstrapService`, `JwtAuthGuard` + `@Roles` + `@CurrentUser`,
> `ServiceTokenGuard` + `@AllowedCallers`, `DatabaseModule.forService`, `withTransaction`,
> typed errors (`NotFoundError`, `ConflictError`, …) and the error envelope.

### Inside each app

```text
apps/<service>/src/
  main.ts                 port from config, /v1 prefix, ValidationPipe, error filter
  app.module.ts
  <feature>/
    <feature>.controller.ts     HTTP, guards, DTOs, Swagger only
    <feature>.service.ts        use cases, rules, transactions
    <feature>.repository.ts     parameterized SQL only
    dto/  domain/  adapters/
    <feature>.service.spec.ts
  health/
apps/<service>/test/      HTTP tests (Supertest)
```

---

## 4. Rules

**Always**
- Layers: **controller → service → repository / adapter**. Controllers have no SQL and no business logic.
  Repositories have no HTTP. Adapters wrap one other service or vendor.
- Validate every input with `class-validator` DTOs (global ValidationPipe: whitelist,
  forbidNonWhitelisted, transform), including internal endpoints and query params.
- Guard order: **valid JWT → role → owns the resource / currently assigned woreda**.
  Wrong role → 403. Not found **or not yours** → 404 (never reveal it exists).
- Use the error envelope `{statusCode, code, message, fieldErrors?, requestId}` from `libs/common`.
- POST photo / refer / reply: require `Idempotency-Key`. Same key + same body → same result;
  same key + different body → 409. Use database unique constraints, not check-then-insert.
- Write business data and its outbox row **in one transaction**. Call other services only **after commit**.
- Timestamps: UTC, `timestamptz`, ISO strings on the wire. IDs: UUID v4.
- Each service reads **only its own schema**. Data from another service comes through its HTTP API.

**Never**
- Never build SQL with string concatenation or template literals containing input. Use `$1, $2…`.
- Never import another app's code (`apps/x` must not import `apps/y`). Share only through `libs/common`.
- Never expose `ai-assessment` or any `/internal/*` route to clients.
- Never log passwords, tokens, phone numbers, symptoms, photos, request bodies or vendor responses.
- Never edit an applied migration. Add a new one.
- Never commit `.env`, keys, uploads, or real personal data. Seeds are synthetic only.
- Never add a dependency without Daniel's OK (`package.json` + `package-lock.json` in one commit).
- Never edit another owner's app without agreement. Never change the contract alone: agree it
  with the owner and the mobile team first.
- Never build out-of-scope features: OTP, refresh tokens, push/SMS/email,
  offline sync, payments, Redis/brokers, Prisma.

---

## 5. Running it

```bash
npm ci
npm run setup:env                  # first time only: creates .env with fresh keys + passwords
docker compose up -d postgres      # Postgres on localhost:${POSTGRES_PORT} (see .env)
npm run db:seed                    # apply migrations + synthetic demo accounts (safe to repeat)

# one service in watch mode (Git Bash):
PORT=3001 npx nest start auth --watch
# PowerShell:  $env:PORT=3001; npx nest start auth --watch

# or everything in Docker:
docker compose up -d --build
curl http://127.0.0.1:3001/health      # each service: 3001, 3002, 3004, 3005, 3006
```

Demo accounts: phones `0900000001` (farmer-a), `0900000002` (farmer-b), `0900000003` (expert-a),
`0900000004` (expert-b); password = `DEMO_PASSWORD` in your `.env`. Never commit `.env`.
Never use `docker compose down -v` unless you mean to delete the local database.

---

## 6. Checks before "done" (paste the real output)

```bash
npm run lint
npm run build            # after conversion: npx nest build <service> for each service you touched
npm test
npm run test:e2e         # HTTP tests, when they exist for your service
```

---

## 7. More detail (read when a skill tells you to)

- `README.md`: full architecture, env vars, Compose, CI
- `CONTRIBUTING.md`: branches, commits, PRs
- `docs/development/`: `parallel-development.md`, `database.md`, `security.md`, `deployment.md`
- `docs/features/<service>.md`: per-service implementation steps
- `docs/testing/test-plan.md`: acceptance tests T01–T12
- `docs/architecture/decisions/`: ADR-001 and ADR-002

Order of authority: **this file → `.agents/skills/*` → `docs/` and README → Superpowers skills**.
If two of them disagree, stop and ask the owner; do not pick silently.
