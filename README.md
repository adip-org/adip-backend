# FarmWise / ADIP Backend

Backend for FarmWise, the ADIP Crop Health Reporting and Expert Review
System. Farmers report sick crops from the mobile app, an AI service gives a
preliminary assessment, and uncertain cases are referred to a woreda
extension worker who reviews and replies; the farmer is notified in the app.

Six NestJS services in one workspace, backed by one PostgreSQL 17 instance
(one schema per service). Plain parameterized SQL via `pg`; no ORM.

| Service (`apps/<name>/`) | Port | Role |
|---|---|---|
| `auth` | 3001 | Phone-number sign-in, farmer/worker registration, `GET /me` |
| `crop-reporting` | 3002 | Cases and crop photos (stored in Cloudinary) |
| `ai-assessment` | 3003 | Preliminary crop assessment — internal only, no host port |
| `expert-review` | 3004 | Referral queue and worker replies |
| `notifications` | 3005 | Farmer notification inbox |
| `report-management` | 3006 | Worker report summaries |

Shared code lives in `libs/common/`; SQL migrations in `database/migrations/`,
seeds in `database/seeds/`. Every service serves its API under `/v1` and a
health check at `/health` (outside `/v1`). Internal routes (`/v1/internal/*`)
require a service token and a caller allowlist.

The client is the Flutter app in
[adip-org/adip-mobile](https://github.com/adip-org/adip-mobile) (one app for
the `farmer` and `extension_worker` roles). It calls the five public
services; it never calls ai-assessment.

## Quick start

Prerequisites: Node.js 24 LTS with npm, and Docker with Compose v2.

```bash
npm ci
npm run setup:env            # first time only: creates .env with fresh keys + passwords
docker compose up --build -d # Postgres, migrate/seed job, then the six services
```

`.env.example` lists every variable the stack reads; `setup:env` generates a
working local `.env` from it. Never commit `.env`. Add real Cloudinary
credentials (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`,
`CLOUDINARY_API_SECRET`) to `.env` before testing crop-photo upload.

Check the five public services are up:

```bash
curl http://127.0.0.1:3001/health   # auth
curl http://127.0.0.1:3002/health   # crop-reporting
curl http://127.0.0.1:3004/health   # expert-review
curl http://127.0.0.1:3005/health   # notifications
curl http://127.0.0.1:3006/health   # report-management
```

ai-assessment (3003) has no host port; it is reachable only inside the
Compose network. Seeded demo accounts and local-development details are in
[AGENTS.md](AGENTS.md) section 5. Do not use `docker compose down -v`
unless you mean to delete the local database.

## Tests

```bash
npm test             # unit tests (Jest, *.spec.ts under apps/ and libs/)
npm run test:e2e     # HTTP end-to-end tests (jest-e2e.json; needs Postgres + .env)
npm run lint
npm run build
```

## Contracts and docs

- API contract: [docs/contracts/openapi.draft.yaml](docs/contracts/openapi.draft.yaml)
  (see [docs/contracts/README.md](docs/contracts/README.md))
- Documentation index: [docs/README.md](docs/README.md)
- Rules, ownership and commands: [AGENTS.md](AGENTS.md) — read it before
  changing anything; where documents disagree, it wins.

The sections below are the longer technical reference.

## Read first

- [Documentation index](docs/README.md), [AGENTS.md](AGENTS.md) and [CONTRIBUTING.md](CONTRIBUTING.md).
- [Architecture](docs/architecture/overview.md), [API and event conventions](docs/contracts/README.md), [parallel development](docs/development/parallel-development.md).
- [Requirements](docs/requirements/functional-requirements.md) and your assigned component guide.
- The existing project SCMP, CI inventory and approved change records govern configuration control. This package is a draft until reviewed.

## 1. Technology stack and prerequisites

| Technology | Purpose | Required knowledge / decision |
|---|---|---|
| Node.js 24 LTS, npm | Runtime and dependencies | Agree exact supported patch; commit package-lock.json, pin CI/Docker runtime |
| TypeScript, NestJS 11 | REST services and dependency injection | Modules, controllers, providers, guards, DTOs, async errors |
| PostgreSQL 17 (proposed) | One instance, separate service schemas/roles | SQL, migrations, seeds, transactions, constraints, authorization |
| `pg` | Database driver | Parameterized SQL; use one migration mechanism (versioned SQL and runner) |
| `@nestjs/config`, `@nestjs/jwt`, `bcryptjs` (retain existing decision; Argon2id alternative needs approval) | Environment, JWT and password hashing | Validation, token claims and expiry, password security |
| `class-validator`, `class-transformer`, `@nestjs/swagger` | DTO validation and OpenAPI | Stable request/response and error contracts |
| Nest multipart upload (Multer), persistent volume | Crop photo storage | Validate content type/signature, size and access; strip unnecessary metadata |
| Existing model/API adapter | Preliminary crop assessment | Dani verifies licensing, availability, supported crops and sample inference |
| ExcelJS | Generate `.xlsx` exports | Same scoped filter as list and summary; safe cells |
| Jest, Supertest | Unit and HTTP integration tests | Mock dependencies and real cross-service tests |
| Docker + Compose v2 | Six images, database, integration | Dockerfiles, env, networks, health, volumes, repeatable migration |
| Git/GitHub Actions | SCM and CI | Reviewed PRs, build/test on push, baseline and release tags |

Do not install every possible package just in case. Use the above stack consistently, commit exact lockfiles, and add dependencies only for assigned features. Suggested tool checks:

```bash
node -v
npm -v
git --version
docker version
docker compose version
```

## 2. Required folder structure

The repository contains one NestJS workspace with six applications, not six separate Git repositories. Keep the generated workspace config and root lockfile under `src/backend/`. Paths below describe the intended layout; create incrementally, not as fake completed files.

```text
adip-backend/
├── .github/workflows/
│   └── ci.yml
├── docs/
│   ├── scm/                 # historical SCMP, D2/D3, working CI register
│   ├── requirements/        # reduced requirements and scope
│   ├── design/              # existing UML and ERD records
│   ├── architecture/        # proposed diagrams and ADRs
│   ├── features/            # six owner guides
│   ├── development/         # shared engineering standards
│   ├── testing/             # test plan
│   ├── contracts/
│   │   ├── openapi.draft.yaml # draft for review; preserve approved openapi.yaml
│   │   ├── asyncapi.draft.yaml # draft WorkerReplied event
│   │   └── README.md       # contract version, ports, compatibility
│   ├── changes/             # CR form, log and links
│   ├── baselines/           # BL1, BL2, BL3 records with two SHAs
│   ├── audit/               # PCA/FCA and tool evidence
│   └── reports/             # SCM and SCD report sources
├── src/backend/
│   ├── apps/
│   │   ├── auth/                 # Habib
│   │   ├── crop-reporting/       # Henok
│   │   ├── ai-assessment/        # Daniel
│   │   ├── expert-review/        # Eyobed
│   │   ├── notifications/        # Dureti
│   │   └── report-management/    # Robel; Eyobed integrates for SCD
│   ├── libs/
│   │   └── common/src/       # shared types, auth verification, errors, HTTP helpers
│   ├── database/
│   │   ├── migrations/       # ordered, service-owned SQL migrations
│   │   ├── seeds/            # synthetic roles, woredas, crops, demo accounts
│   │   └── README.md        # clean migration, seed and reset instructions
│   ├── nest-cli.json
│   ├── package.json
│   ├── package-lock.json
│   ├── tsconfig.json
│   ├── .dockerignore
│   └── eslint.config.*
├── tests/
│   ├── fixtures/            # canonical request/response/event fixtures
│   ├── integration/         # service interactions and acceptance tests
│   └── reports/             # actual test evidence only
├── releases/                # release notes + cross-repo manifests
├── compose.yaml              # DB + six apps, no separate web client
├── .env.example             # non-secret values/variable names only
├── .gitignore
├── CONTRIBUTING.md
└── README.md
```

Use the same internal structure in each `apps/<service>/` (only the folders needed for that service):

```text
apps/<service>/
├── src/
│   ├── main.ts             # port, /v1 prefix, validation, startup
│   ├── app.module.ts
│   ├── <feature>/
│   │   ├── <feature>.module.ts
│   │   ├── <feature>.controller.ts
│   │   ├── <feature>.service.ts
│   │   ├── <feature>.repository.ts  # only if owns persistent data
│   │   ├── dto/
│   │   ├── domain/          # types/state rules
│   │   ├── adapters/        # provider / other service HTTP client
│   │   └── <feature>.service.spec.ts
│   └── health/             # /health outside /v1, or document exact path
├── test/                   # service HTTP tests
├── tsconfig.app.json
├── Dockerfile
└── README.md               # endpoints, env, dependencies, test/run steps
```

`libs/common` is shared source code compiled into each image, not a seventh service. Do not place all business logic there. Do not import another app's internal controller, repository or database tables across service boundaries.

## 3. One-time scaffold (Daniel, reviewed by Habib/Eyobed)

Use Git Bash or equivalent. Work on `feature/project-setup` from current develop. If a scaffold already exists, inspect/reconcile rather than regenerate. Existing docs, CI history and initial repository files must be preserved.

Both projects are already initialized according to the team. First inspect the actual backend paths and `nest-cli.json`; do not run `nest new` again. If it is a standard Nest application, Daniel should convert it once on a reviewed setup branch using `npx nest generate app <missing-service>` (first generation converts the workspace). Preserve the original app and resolve its name as `auth` or generate auth and retire the default app via review. Generate only missing applications and the common library. Confirm names, build entrypoints and tests before merging. Do not create nested Git repositories.

Install missing approved dependencies only (from the actual workspace root):

```bash
npm install @nestjs/config @nestjs/jwt @nestjs/swagger class-validator class-transformer pg bcryptjs exceljs
npm install -D @types/pg @types/multer
```

Daniel owns changes to workspace configuration and lockfile; coordinate dependency changes. `npm ci` on subsequent clones. Local development can use a local PostgreSQL installation and individual Nest applications; Docker is not required to edit or unit test a service. Docker Compose remains required for the integrated SCD delivery. Never claim migration, seed or Compose scripts exist before verifying them.

For subsequent developers:

```bash
cd src/backend
npm ci
npx nest build auth
# Set PORT=3001 in the shell/env or use a documented npm script:
PORT=3001 npx nest start auth --watch
```

All apps must read `PORT` from validated config, not all listen on default 3000. Each owner provides named `dev`, `build` and test commands in workspace scripts or service README. Root CI must run all six builds/tests, not only the default app. Example `npx nest build crop-reporting` and `npx nest start crop-reporting --watch`. Use actual generated Jest configuration to include `apps/` and `libs/`; add per-app/e2e test configs and ensure each app has meaningful assertions, not just default scaffold tests.

## 4. Routing and service integration conventions

No extra API gateway or message broker is needed for this proposed course deployment. The backend exposes service ports directly to clients in local development, with auth checks on every relevant request. A single Flutter application serves both farmer and extension-worker roles. Services use Docker DNS internally. Host URLs are configurable, not hardcoded.

| Service / Compose DNS | Port | Client-facing routes (all under `/v1`) | Internal access |
|---|---:|---|---|
| `auth` | 3001 | POST `/auth/login/password`, POST `/auth/logout`, GET `/me` | Verify JWT and worker assignments; service identity checks as needed |
| `crop-reporting` | 3002 | GET `/admin-areas`, `/crops`, `/cases`; PUT/GET `/cases/{caseId}`; POST `/cases/{caseId}/photos`, `/cases/{caseId}/refer`; authorized photo access | Case ownership/details and authorized case query; status projection update |
| `ai-assessment` | 3003 | No public client route needed | POST `/internal/assessments`; provider adapter; no host port in normal Compose |
| `expert-review` | 3004 | GET `/worker/referrals`, GET `/worker/referrals/{referralId}`, POST `/worker/referrals/{referralId}/reply` | Idempotent referral creation, authorized reply/case queries; reply outbox |
| `notifications` | 3005 | GET `/notifications`, POST `/notifications/{notificationId}/read` | POST `/internal/events/worker-replied` (proposed event delivery endpoint) |
| `report-management` | 3006 | GET `/worker/reports/cases`, `/worker/reports/summary`, `/worker/reports/export` | Authorized case/reply queries |

Example URLs: host `http://localhost:3001/v1`, Android emulator `http://10.0.2.2:3001/v1`, Compose service `http://auth:3001/v1`. Each client uses per-service base URLs (not one nonexistent gateway). Use `/health` consistently, exclude it from the `/v1` prefix or document the actual path. Validate status codes and stable error body in OpenAPI. Internal routes require a separate service credential or another documented trusted service-auth scheme; network isolation alone is insufficient. Never allow client-supplied owner/worker ID to override identity from a validated token.

## 5. Database and configuration

Use one PostgreSQL instance with service-owned schemas and restricted service roles. Example ownership: `auth` owns users, admin areas, extension assignments; `crop_reporting` owns crops, cases and photos; `ai_assessment` owns assessment and threshold records; `expert_review` owns referrals, replies and outbox; `notifications` owns notifications; report management reads scoped service interfaces, not unrestricted DB joins. Adjust source schema names in the reduced migration design and keep cross-service logical IDs consistent. Cross-schema constraints may be managed through the migration owner if chosen; never give every runtime service DB superuser access.

Retain only relevant fields from the broader `adip_schema.sql`; do not import the entire PostGIS schema. Use ordered SQL migrations and a version ledger, run against an empty database, then seed synthetic farmers/workers in different woredas and supported crops. Use a unique phone and active referral constraint, foreign keys where the ownership design permits, event idempotency, UTC timestamps, and transactions. Separate migrations from runtime start; one designated migration job applies changes and reports failures. Use parameterized queries. Do not drop existing data casually; any destructive demo reset must be explicit and local only.

Root `.env.example` should document these proposed keys (all secret values must be supplied locally, not committed):

```dotenv
POSTGRES_DB=adip
POSTGRES_USER=adip_migrator
POSTGRES_PASSWORD=
AUTH_DATABASE_URL=
CROP_DATABASE_URL=
AI_DATABASE_URL=
REVIEW_DATABASE_URL=
NOTIFICATION_DATABASE_URL=
JWT_PRIVATE_KEY=
JWT_PUBLIC_KEY=
JWT_ISSUER=adip-auth
JWT_AUDIENCE=adip-api
JWT_TTL_SECONDS=3600
INTERNAL_SERVICE_CREDENTIALS=
# Per-caller credentials format to be agreed and validated; see security guide.
AI_PROVIDER=
AI_API_KEY=
AI_TIMEOUT_MS=10000
AUTH_URL=http://auth:3001/v1
CROP_URL=http://crop-reporting:3002/v1
AI_URL=http://ai-assessment:3003/v1
REVIEW_URL=http://expert-review:3004/v1
NOTIFICATION_URL=http://notifications:3005/v1
REPORT_URL=http://report-management:3006/v1
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
```

The secret mechanism and exact variable names are proposed; validate them at startup. Use proposed RS256 signing: only auth holds the private key; other services verify using the public key. Configure per-caller internal credentials as described in the security guide. Never expose JWT signing keys or provider keys to Flutter clients. Hash passwords with a suitable work factor, validate token signature/issuer/audience/expiry and recheck server-side role/woreda/ownership. Access-only JWT expires after 60 minutes; no refresh in this scope. Logout clears client session, not server revocation.

## 6. Component implementation order and owner checklist

The first four components work in parallel with shared fixtures. The table defines minimum outputs, not completed work.

| Owner / component | Required implementation | Tests and handoff |
|---|---|---|
| Habib / auth | Seed accounts, password login, JWT, role/ownership guards, worker assignment query; shared Flutter login/session integration | Wrong password/expired token/role denial/logout; provide token claims and fixture |
| Henok / crop-reporting | Case + image save first, protected photo, own case history, reference data, assessment call, manual/auto referral; farmer screens | Invalid upload/other farmer denied; AI outage retains case; duplicate referral prevented |
| Daniel / ai-assessment | Real model adapter with timeout/error mapping, supported crops, configurable threshold, preliminary result, reason codes; persist assessment | Labeled mock tests and actual provider sample evidence; clear/uncertain/unsupported/outage results |
| Eyobed / expert-review | Worker-scoped queue/detail, reply actions, durable save, outbox event and case status synchronization; expert Flutter UI | Cross-woreda denial, correct reply state, retry with same eventId; provide event fixture |
| Dureti / notifications | Idempotent event consumer, persistent inbox, ownership, read state and deep link; Flutter inbox | Duplicate replay, other farmer denial, correct case link, read state |
| Robel / report-management | Scoped filters/summary/XLSX, actual case/reply service APIs; expert Flutter reports UI with Eyobed | Identical filtered screen/export rows, date boundaries, counts and average reply time |

Crop Reporting is the case owner; Expert Review owns referrals and replies. Coordinate case-status updates through an idempotent internal API/event, not direct writes to another service's tables. A reply transaction writes reply and outbox together; a dispatcher retries delivery to notifications and any required case status projection using stable event ID. Notify only after durable reply save; do not lose the event on service outage. Report queries must preserve worker authorization. Reports read scoped crop case snapshots (including referral/reply timing); a separately authorized review query is needed only if the snapshot is insufficient. Use synthetic data and separate AI preliminary output from worker response. Keep payment, OTP, marketplace, outbreak, offline sync and simulation out of scope.

## 7. Docker Compose and integration (Daniel)

Create an image per backend app. Each Dockerfile uses build context `./src/backend`, installs the locked dependencies, builds only the named Nest app and runs its verified compiled entrypoint. Do not assume the dist path: inspect `nest-cli.json` and the actual `dist/apps/<name>/` output. Use a pinned Node base, non-root runtime where practical, no build secrets and `.dockerignore`. Each container listens on its service port and has a health check using a tool present in the image. PostgreSQL gets its own persistent volume; crop photos are stored in Cloudinary by the crop service only (AI uses authorized internal photo retrieval, and the Cloudinary URL is never exposed to clients). AI service has no normal host port mapping. Do not expose DB credentials or internal endpoints to untrusted networks.

Root Compose services: `postgres`, migration/seed job, `auth`, `crop-reporting`, `ai-assessment`, `expert-review`, `notifications`, `report-management`. Use health-aware startup plus retries; dependency startup order alone is not readiness. Bind host ports 3001,3002,3004,3005,3006 to loopback by default (for physical device testing, use controlled LAN binding and firewall). Define `.env` locally from `.env.example` before starting. After Daniel implements the required compose file/scripts:

```bash
# Repository root
cp .env.example .env
# Fill local secrets, URLs and DB role credentials before running.
docker compose config --quiet
docker compose up --build -d
docker compose ps
docker compose logs auth crop-reporting expert-review
```

Document exact migration/seed commands in `src/backend/database/README.md`, and run them before declaring integration ready. Check all health endpoints, run actual acceptance tests and verify persistent storage. Do not use `docker compose down -v` unless explicitly resetting disposable demo data.

## 8. CI, SCM and evidence

Create `.github/workflows/ci.yml` for `push` and `pull_request`: checkout, pinned Node setup/cache with `src/backend/package-lock.json`, `npm ci`, lint, build all apps, Jest unit tests, then PostgreSQL/Compose integration as feasible. Make clear which tests run in each job; store real reports/artifacts. Add a Docker build matrix for all six images, plus a cross-repo integration job/manual verified run using explicit client SHAs. Do not expose secrets to untrusted PRs. Review draft OpenAPI/AsyncAPI and fixtures, then publish approved revision before client integration. Link commits/PRs to CI IDs and CRs; update CI register repository paths and versions. Use approved BL1/BL2/BL3 tags according to `START_HERE.md` and two coordinated GitHub releases v1.0/v1.1.

## 9. Deployment gates and analytics scope

On each push/PR, build and test all six services; on an approved release candidate, build immutable images identified by commit SHA (and record digests), start Compose with the matching Flutter revision, apply migrations, run health and acceptance checks, then approve and publish compatible artifacts. Deploy to the local demonstration host; remote deployment is not required. Keep the previous release manifest and take a database backup before migrations; rollback only to schema-compatible images or restore the approved backup.

Reports use authorized case/reply service APIs and produce matching Excel rows. Google Cloud BigQuery and Power BI are optional analytics extensions, not dependencies of the course application. If selected formally, export only aggregate synthetic data, provision least-privilege access, load a BigQuery table, connect Power BI and record refresh and four filtered visuals. No credentials or personal data in source, screenshots or exports. Do not claim these tools were used until verified.

## 10. Engineering rules (adapted from the supplied NestJS example)

| Layer | Owns | Must not |
|---|---|---|
| Controller | HTTP, Swagger, guards, input and response DTO mapping | SQL, vendor SDKs, business logic |
| Service | Use cases, policy checks, transaction orchestration and domain events | HTTP response objects or database row types |
| Repository | Parameterized SQL, transaction-aware queries, mapping rows to domain types | HTTP or another service's private schema |
| Adapter | One external service/provider behind a typed interface | Leak vendor payloads or bypass authorization |

Use strict TypeScript; no `any` or unsafe non-null assertions to silence errors. Validate inbound DTOs with `class-validator` and `class-transformer` (including internal calls, query/path params and multipart metadata). Global ValidationPipe with whitelist, forbidNonWhitelisted and transform; explicitly convert and validate scalar query values. Controllers return response DTOs, not persistence rows. Inject the database pool only in repository/infrastructure code; transaction-scoped repositories share the same checked-out client. For cross-service reads, use typed HTTP adapters, never another application's repository. File names kebab-case, classes PascalCase, events past tense and error codes UPPER_SNAKE_CASE. Use UTC ISO timestamps. Do not log tokens, passwords, photo bytes or raw request bodies.

Persist business data and outbox in one transaction. Dispatch only after commit, with bounded HTTP timeouts and idempotent receivers. Never hold a SQL transaction open during network inference. Use a database-backed job/outbox mechanism rather than adding Redis/BullMQ to the course scope. Use the [shared API conventions](docs/contracts/README.md) for authorization, stable error envelope, retry, state and pagination. No new Prisma dependency or change to `/api/v1` without an approved decision; our current mobile contract is `/v1`.

## 11. Feature definition of done

- Reviewed OpenAPI/AsyncAPI and fixtures match implementation; Swagger decorators match the canonical contract.
- DTO validation, scoped authorization, repository mappings and transaction/idempotency behavior tested.
- Unit, HTTP and relevant real integration tests pass; report exact commands/results. Do not chase an arbitrary coverage percentage.
- Environment documentation, migration and service run/build instructions updated; service image builds.
- Task, CI IDs, applicable approved CR, meaningful commits and independent PR review are recorded.
- Compatible Flutter SHA and actual handoff evidence recorded; mocks alone do not satisfy integration.

## 12. References and handover

- Reduced ADIP requirements specification, sections 2–6 (FR-01–09, TC-01–12).
- NestJS CLI: https://docs.nestjs.com/cli/monorepo and https://docs.nestjs.com/cli/usages
- Docker Compose: https://docs.docker.com/compose/
- OpenAPI: https://spec.openapis.org/ ; AsyncAPI: https://www.asyncapi.com/docs

The exact provider, runtime patch versions, SQL migration runner, actual repository status and tests remain to be confirmed. Draft contracts are in docs/contracts; proposed 60-minute JWT, RS256, error envelope, photo limits and idempotency require review with Flutter. The commands are setup instructions, not executed build evidence.
