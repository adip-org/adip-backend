# FarmWise — ADIP Backend Technical Reference

Six independently deployable NestJS 11 applications in a single monorepo for the ADIP Crop Health Reporting and Expert Review System. This repository also hosts canonical cross-repository documentation, API/event contracts, SQL migrations, and Docker Compose integration.

> For a quick overview and setup guide, see the root [README.md](../README.md).  
> Authoritative rules: [AGENTS.md](../AGENTS.md) → `.agents/skills/*` → [docs/](README.md).

---

## 1. Technology Stack and Decisions

| Technology | Purpose | Notes |
| --- | --- | --- |
| **Node.js 24 LTS, npm** | Runtime and package management | Pinned in `Dockerfile` (`node:24-alpine`); commit `package-lock.json` |
| **TypeScript, NestJS 11** | Six REST microservices + DI | Webpack monorepo configured in `nest-cli.json` |
| **PostgreSQL 17 (`pg`)** | Single instance, service-owned schemas | Parameterized SQL only (no Prisma/TypeORM); checksummed SQL migrations |
| **`@nestjs/config`, `@nestjs/jwt`, `bcryptjs`, `@nestjs/throttler`** | Config, RS256 JWT, password hashing, rate limiting | Access-only JWT (60 min, `iss=adip-auth`, `aud=adip-api`, no refresh tokens) |
| **`class-validator`, `class-transformer`, `@nestjs/swagger`** | DTO validation & OpenAPI docs | Global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`) |
| **Multer + Cloudinary (`cloudinary`)** | Crop photo upload & storage | Proxied server-side; Cloudinary URLs are never exposed to clients |
| **Gemini Vision adapter** | Preliminary crop assessment | Internal-only `ai-assessment` service; configurable via `AI_*` env vars |
| **ExcelJS (`exceljs`)** | `.xlsx` report exports | Sanitized cells, capped at `MAX_REPORT_ROWS=5000` |
| **Jest + Supertest** | Unit & real-DB HTTP E2E tests | E2E specs named `*.e2e-spec.ts` |
| **Docker + Compose v2** | Six images, Postgres 17, migrate/seed job | Multi-stage `Dockerfile`, non-root `USER node`, `/health` checks |
| **GitHub Actions** | CI pipeline | `.github/workflows/ci.yml` runs lint, matrix build (6 apps), unit tests |

Check local tools:

```bash
node -v
npm -v
git --version
docker version
docker compose version
```

---

## 2. Actual Repository Layout

The NestJS monorepo lives at the **repository root** (not `src/backend/`).

```text
adip-backend/
├── .github/workflows/ci.yml        # Lint, 6-app build matrix, unit tests
├── apps/
│   ├── auth/                       # Habib — port 3001, schema `auth`
│   ├── crop-reporting/             # Henok — port 3002, schema `crop_reporting`
│   ├── ai-assessment/              # Daniel — port 3003, schema `ai_assessment` (internal only)
│   ├── expert-review/              # Eyobed — port 3004, schema `expert_review`
│   ├── notifications/              # Dureti — port 3005, schema `notifications`
│   └── report-management/          # Robel (+Eyobed) — port 3006 (stateless)
├── libs/
│   └── common/src/                 # Shared @app/common library (guards, DB, errors, bootstrap)
├── database/
│   ├── migrate.mjs                 # Ordered SQL runner with SHA-256 checksum ledger
│   ├── migrations/                 # 12 versioned service-owned SQL migrations
│   ├── reference/eth_admin_areas.csv
│   ├── seeds/                      # Idempotent synthetic areas, demo accounts, crops
│   └── scripts/                    # approve-worker.mjs, invite-codes.mjs
├── docs/
│   ├── architecture/               # overview.md, ADRs, .dot/.svg diagrams
│   ├── contracts/                  # openapi.draft.yaml, asyncapi.draft.yaml, fixtures/
│   ├── development/                # database, deployment, parallel-development, security
│   ├── features/                   # Six component owner guides
│   ├── requirements/               # FR, NFR, traceability matrix
│   ├── scm/                        # Configuration control & CR records
│   └── testing/                    # test-plan.md
├── scripts/                        # setup-env.mjs, start-all.{mjs,ps1,cmd}, stop-all.*
├── compose.yaml                    # Postgres 17 + migrate + 6 services
├── Dockerfile                      # Multi-stage build (deps, build, tools, runtime)
├── jest-e2e.json
├── nest-cli.json
├── package.json
├── package-lock.json
├── LICENSE
└── README.md
```

Each service under `apps/<service>/` follows the same internal structure:

```text
apps/<service>/
├── src/
│   ├── main.ts                     # PORT, /v1 prefix, Swagger /docs, bootstrap
│   ├── <service>.module.ts
│   └── <feature>/
│       ├── <feature>.controller.ts # HTTP, guards, Swagger, DTOs
│       ├── <feature>.service.ts    # Use cases, policy, transactions
│       ├── <feature>.repository.ts # Parameterized SQL only
│       ├── dto/                    # class-validator DTOs
│       ├── domain/                 # Pure domain types & rules
│       ├── adapters/               # External vendor / internal HTTP clients
│       └── *.spec.ts               # Unit tests
├── test/                           # *.e2e-spec.ts (real PostgreSQL)
└── tsconfig.app.json
```

`libs/common` is compiled into each service image—it is **not** a seventh service. Never import directly from another `apps/<other>/` directory.

---

## 3. Service Routing & Endpoints

All public routes are prefixed with `/v1`. Health checks live at `/health` (excluded from `/v1`). Swagger UI is mounted at `/docs` on each running service.

| Service (Compose DNS) | Port | Schema | Public Routes (under `/v1`) | Internal Routes (`X-Service-Token`) |
| --- | ---: | --- | --- | --- |
| `auth` | `3001` | `auth` | `POST /auth/login/password`, `POST /auth/logout`, `GET /me`, `GET /me/profile`, `PATCH /me/profile`, `POST /me/password`, `GET /auth/areas`, `POST /auth/register/farmer`, `POST /auth/register/extension-worker` | `GET /internal/users/:userId` |
| `crop-reporting` | `3002` | `crop_reporting` | `GET /admin-areas`, `GET /admin-areas/assigned`, `GET /crops`, `POST /cases`, `PUT /cases/:caseId`, `PATCH /cases/:caseId`, `GET /cases`, `GET /cases/:caseId`, `POST /cases/:caseId/photos`, `GET /cases/:caseId/photos/:photoId`, `POST /cases/:caseId/refer` | `GET /internal/cases`, `GET /internal/cases/:caseId`, `GET /internal/cases/:caseId/photos/:photoId`, `POST /internal/events/worker-replied` |
| `ai-assessment` | `3003` | `ai_assessment` | *(None — internal only, no host port in Compose)* | `POST /internal/assessments` |
| `expert-review` | `3004` | `expert_review` | `GET /worker/referrals`, `GET /worker/referrals/:referralId`, `POST /worker/referrals/:referralId/reply` | `POST /internal/referrals`, `GET /internal/replies/:replyId` |
| `notifications` | `3005` | `notifications` | `GET /notifications`, `POST /notifications/:notificationId/read` | `POST /internal/events/worker-replied` |
| `report-management` | `3006` | *(stateless)* | `GET /worker/reports/cases`, `GET /worker/reports/summary`, `GET /worker/reports/export` | *(None)* |

- **Guard order:** valid JWT → role (`farmer` | `extension_worker`) → resource ownership / currently assigned woreda. Wrong role returns `403`; missing or unauthorized resource returns `404`.
- **Internal auth:** `ServiceTokenGuard` (constant-time compare on `X-Service-Token`) + `@AllowedCallers(...)`.
- **Error envelope:** `{ statusCode, code, message, fieldErrors?, requestId }` via `ErrorEnvelopeFilter` in `libs/common`.

---

## 4. Database, Migrations & Event Flow

### Applied Migrations (`database/migrations/`)
1. `202612121600_auth_create_schema.sql`
2. `202612130100_auth_self_registration.sql`
3. `202612130200_auth_admin_hierarchy_invite_codes.sql`
4. `202612130300_crop_reporting_create_schema.sql`
5. `202612130400_crop_reporting_optional_symptoms.sql`
6. `202612130500_expert_review_create_schema.sql`
7. `202612250100_ai_assessment_create_schema.sql`
8. `202612250200_perf_indexes.sql`
9. `202612270100_crop_reporting_cloudinary_photos.sql`
10. `202612272100_expert_review_outbox_delivery.sql`
11. `202612272110_notifications_create_schema.sql`
12. `202612280100_auth_profile_staff_id.sql`

> Never edit an applied migration — `database/migrate.mjs` verifies SHA-256 checksums in `public.schema_migrations`.

### Durable Job & Outbox Patterns
- **Case & assessment:** Photo upload saves photo metadata + `crop_reporting.jobs` (`kind='assessment'`) in one transaction; `CropService` polls due jobs, calls `ai-assessment`, and queues `kind='referral'` when AI returns `uncertain`, `unsupported`, or `failed`. Queued referral jobs are retried automatically by `processPendingReferrals()`.
- **Reply delivery (`WorkerReplied`):** `expert-review` saves `replies` + `outbox` + updates `referrals.status='answered'` + `mutation_keys` in one transaction. The outbox dispatcher delivers to `crop-reporting` first (which fetches the reply via `GET /internal/replies/:replyId` and projects `answered`), then `notifications`, with capped exponential backoff (`5s–60s`) and per-destination timestamps.
- **Idempotency:** `POST` photo, refer, and reply require `Idempotency-Key` with DB unique constraint `(actor_id, route, key)` — same hash replays; different hash returns `409`.

---

## 5. Environment Variables

Generate `.env` automatically with `npm run setup:env`, then fill in provider keys. Key variables (see `.env.example`):

```dotenv
POSTGRES_DB=adip
POSTGRES_USER=adip_migrator
POSTGRES_PASSWORD=
POSTGRES_PORT=5432

MIGRATION_DATABASE_URL=
AUTH_DB_PASSWORD=
AUTH_DATABASE_URL=
CROP_DB_PASSWORD=
CROP_DATABASE_URL=
AI_DB_PASSWORD=
AI_DATABASE_URL=
REVIEW_DB_PASSWORD=
REVIEW_DATABASE_URL=
NOTIFICATION_DB_PASSWORD=
NOTIFICATION_DATABASE_URL=

JWT_PRIVATE_KEY=
JWT_PUBLIC_KEY=
JWT_ISSUER=adip-auth
JWT_AUDIENCE=adip-api
JWT_TTL_SECONDS=3600
BCRYPT_ROUNDS=12

INTERNAL_SERVICE_CREDENTIALS=
DEMO_PASSWORD=

AUTH_URL=http://auth:3001/v1
CROP_URL=http://crop-reporting:3002/v1
AI_URL=http://ai-assessment:3003/v1
REVIEW_URL=http://expert-review:3004/v1
NOTIFICATION_URL=http://notifications:3005/v1
REPORT_URL=http://report-management:3006/v1

AI_PROVIDER=gemini
AI_MODEL=
AI_FALLBACK_MODEL=
AI_TIMEOUT_MS=15000
AI_API_KEY=

CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=

AUTH_SIGNUP_RATE_LIMIT=5
```

- Only `auth` should hold `JWT_PRIVATE_KEY` in production deployments; other services verify tokens with `JWT_PUBLIC_KEY`.
- Never commit `.env`, API keys, demo passwords, or uploaded crop photos.

---

## 6. Component Ownership

| Owner | Service | Core Responsibilities |
| --- | --- | --- |
| Habib | `auth` | Seed accounts, password login, RS256 JWT, self-registration, invite codes, profile/password management, internal user lookup |
| Henok | `crop-reporting` | Reference data, case CRUD, Cloudinary photo proxy, assessment job queue, manual/auto referral retry |
| Daniel | `ai-assessment` | Vision model adapter (Gemini), timeouts/error mapping, threshold & reason codes, assessment persistence, Compose/CI |
| Eyobed | `expert-review` | Woreda-scoped queue/detail, one-shot replies (`advise` / `request_clearer_photo`), transactional outbox dispatcher |
| Dureti | `notifications` | Idempotent `WorkerReplied` consumer, farmer inbox, unread counts, mark-as-read |
| Robel (+Eyobed) | `report-management` | Scoped case list, summary metrics (pending/answered/avg reply time), sanitized Excel export |

---

## 7. Layer Rules & Engineering Conventions

| Layer | Owns | Must Not |
| --- | --- | --- |
| Controller | HTTP, Swagger decorators, guards, DTO validation | SQL, vendor SDKs, business logic |
| Service | Use cases, policy checks, transaction orchestration | Express req/res objects or raw DB row types |
| Repository | Parameterized SQL, transactions, domain mapping | HTTP calls or another service's private tables |
| Adapter | One external vendor or internal service HTTP client | Leak vendor payloads or bypass authorization |

- File names: `kebab-case`; classes: `PascalCase`; error codes: `UPPER_SNAKE_CASE`; UTC ISO timestamps.
- Never log tokens, passwords, phone numbers, symptoms, photo bytes, raw request bodies, or vendor responses.
- Keep `main` and `develop` clean; use `feature/<name>`, `bugfix/CR-xxx`, or `hotfix/<name>` with Conventional Commits (`type(scope): imperative summary`, ≤72 chars).

---

## 8. Running & Testing

```bash
# Install dependencies
npm ci

# Environment, migrations & synthetic demo seeds
npm run setup:env
npm run db:migrate
npm run db:seed

# Worker approval & invite code helpers
npm run auth:pending
npm run auth:approve -- <userId>
npm run auth:invite -- <woredaId>
npm run auth:invites

# Build & lint
npx nest build auth
npm run lint

# Start / stop all microservices locally (PowerShell / Node)
node scripts/start-all.mjs
node scripts/stop-all.mjs

# Docker Compose (Postgres + migrate + 6 services)
docker compose config --quiet
docker compose up --build -d
docker compose ps

# Unit & E2E tests
npx jest --testPathIgnorePatterns=e2e-spec --forceExit
npm run test:e2e
```

---

## 9. Definition of Done

- OpenAPI/AsyncAPI and fixtures match implementation; Swagger decorators match the contract.
- DTO validation, RBAC/woreda authorization, idempotency, and rollback behavior tested.
- Build, lint, unit tests, and applicable E2E tests pass with real command output recorded.
- No secrets, private data, or uploaded photos committed.
- Related Flutter PR/SHA and docs updated as needed.

---

## 10. References & Known Limitations

- [Architecture overview](architecture/overview.md) · [Contracts](contracts/README.md) · [Security](development/security.md) · [Database](development/database.md) · [Deployment](development/deployment.md) · [Test plan](testing/test-plan.md)
- NestJS CLI Monorepo: https://docs.nestjs.com/cli/monorepo
- Docker Compose: https://docs.docker.com/compose/
- OpenAPI 3.1: https://spec.openapis.org/ · AsyncAPI 3.0: https://www.asyncapi.com/docs

**Known items remaining on `develop`:** scope per-service secrets in `compose.yaml` (remove legacy `photos` volume), untrack 9 legacy PNGs under `data/photos/`, enable Postgres E2E tests in `.github/workflows/ci.yml`, remove the cross-schema `auth.admin_areas` read in `crop-reporting`, add `class-validator` DTOs to remaining `crop-reporting` query params, verify EXIF stripping with `strip_profile` on Cloudinary uploads, and ensure `ai-assessment` requires PostgreSQL (and checks it on `/health`).
