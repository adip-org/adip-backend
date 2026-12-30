# FarmWise — ADIP Backend

FarmWise is a crop health reporting and expert review platform built for Ethiopian farmers and agricultural extension workers. This repository contains **six independently deployable NestJS 11 microservices** backed by **PostgreSQL 17**, **Cloudinary** photo storage, and **Gemini Vision** preliminary crop assessment, powering the companion [FarmWise Mobile (Flutter)](https://github.com/adip-org/adip-mobile) application.

> For deep engineering rules, migrations, internal routes, outbox mechanics, and DoD checklists, read [docs/TECHNICAL.md](docs/TECHNICAL.md).  
> Project documentation PDF: [FarmWise_SCD_Project_Documentation_Final.pdf](FarmWise_SCD_Project_Documentation_Final.pdf) (also in [docs/FarmWise_SCD_Project_Documentation_Final.pdf](docs/FarmWise_SCD_Project_Documentation_Final.pdf)).
>
> API contract: [docs/contracts/openapi.draft.yaml](docs/contracts/openapi.draft.yaml)
> (see [docs/contracts/README.md](docs/contracts/README.md)) ·
> Documentation index: [docs/README.md](docs/README.md) ·
> Rules, ownership and commands: [AGENTS.md](AGENTS.md) — read it before
> changing anything; where documents disagree, it wins.

## 🌐 Live Demo

- 🔗 [Backend API Docs](Coming%20soon) *(Coming soon)*
- 🔗 Local Swagger UI (when running locally):
  - Auth: `http://localhost:3001/docs`
  - Crop Reporting: `http://localhost:3002/docs`
  - Expert Review: `http://localhost:3004/docs`
  - Notifications: `http://localhost:3005/docs`
  - Report Management: `http://localhost:3006/docs`
  - *(AI Assessment on port `3003` is internal-only.)*

---

## 🧰 Tech Stack

### 🗄️ Backend
- **Node.js 24 LTS** & **TypeScript**
- **NestJS 11** (6-app webpack monorepo + shared `@app/common` library)
- **PostgreSQL 17** (`pg` driver, parameterized SQL, versioned SQL migrations)
- **RS256 JWT** access tokens (`@nestjs/jwt`), **`bcryptjs`**, **`@nestjs/throttler`**
- **RESTful API** (`/v1` prefix) with **`class-validator`**, **`class-transformer`**, and **`@nestjs/swagger`**
- **Cloudinary** (`cloudinary`) for protected server-proxied crop photo storage
- **Gemini Vision** adapter for preliminary AI crop assessments
- **ExcelJS** (`exceljs`) for sanitized `.xlsx` report exports

### 🛠️ DevOps & Testing
- **Docker** & **Docker Compose v2** (multi-stage `node:24-alpine` builds)
- **Jest** & **Supertest** (unit + real-PostgreSQL E2E tests)
- **ESLint**, **Prettier**, & **GitHub Actions** CI

---

## 📂 Project Structure

```text
adip-backend/
├── apps/
│   ├── auth/                  # Port 3001 — login, JWT, registration, profile/password
│   ├── crop-reporting/        # Port 3002 — areas, crops, cases, Cloudinary photos, referrals
│   ├── ai-assessment/         # Port 3003 — internal-only Gemini crop assessment
│   ├── expert-review/         # Port 3004 — worker queue, replies, transactional outbox
│   ├── notifications/         # Port 3005 — farmer inbox & unread counts
│   └── report-management/     # Port 3006 — KPI summary, filtered cases, Excel export
├── libs/
│   └── common/src/            # Shared guards, DB helpers, error envelope, bootstrap
├── database/
│   ├── migrate.mjs            # Checksummed SQL migration & seed runner
│   ├── migrations/            # 12 ordered SQL migrations
│   ├── reference/             # Synthetic Ethiopian admin areas CSV
│   ├── seeds/                 # Idempotent demo accounts, areas, crops
│   └── scripts/               # approve-worker.mjs & invite-codes.mjs
├── docs/                      # TECHNICAL.md, architecture, contracts, SCM, testing
├── scripts/                   # setup-env.mjs, start-all / stop-all helpers
├── compose.yaml               # Postgres 17 + migrate + 6 services
├── Dockerfile                 # Multi-stage service image build
├── jest-e2e.json
├── nest-cli.json
├── package.json
├── package-lock.json
├── LICENSE
└── README.md
```

---

## ⚙️ Installation & Setup

### 🔧 Prerequisites

- **Node.js 24 LTS** & **npm**
- **PostgreSQL 17** (local install) or **Docker + Docker Compose v2**
- **Git**

### 📦 Local Setup

```bash
git clone https://github.com/adip-org/adip-backend.git
cd adip-backend
git checkout develop

# Install dependencies
npm ci

# Generate .env with fresh RS256 keys, DB passwords, and service tokens
npm run setup:env
# Edit .env to add AI_API_KEY, AI_MODEL, and CLOUDINARY_* credentials

# Run migrations and synthetic demo seeds
npm run db:migrate
npm run db:seed

# Start all 6 microservices locally
node scripts/start-all.mjs
```

### 🐳 Docker Compose Setup

```bash
npm run setup:env
# Update .env with AI_* and CLOUDINARY_* values
docker compose config --quiet
docker compose up --build -d
docker compose ps
```

Check the five public services are up (ai-assessment on 3003 has no host
port; it is reachable only inside the Compose network):

```bash
curl http://127.0.0.1:3001/health   # auth
curl http://127.0.0.1:3002/health   # crop-reporting
curl http://127.0.0.1:3004/health   # expert-review
curl http://127.0.0.1:3005/health   # notifications
curl http://127.0.0.1:3006/health   # report-management
```

Do not use `docker compose down -v` unless you mean to delete the local
database.

---

## 🔐 Environment Variables

Copy via `npm run setup:env` (never commit `.env`). Core keys from `.env.example`:

```dotenv
POSTGRES_DB=adip
POSTGRES_USER=adip_migrator
POSTGRES_PASSWORD=
POSTGRES_PORT=5432

MIGRATION_DATABASE_URL=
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
DEMO_PASSWORD=

AUTH_URL=http://auth:3001/v1
CROP_URL=http://crop-reporting:3002/v1
AI_URL=http://ai-assessment:3003/v1
REVIEW_URL=http://expert-review:3004/v1
NOTIFICATION_URL=http://notifications:3005/v1
REPORT_URL=http://report-management:3006/v1

AI_PROVIDER=gemini
AI_MODEL=
AI_TIMEOUT_MS=15000
AI_API_KEY=

CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
```

---

## 🧪 Testing

```bash
# Lint & build
npm run lint
npx nest build auth

# Unit tests (no DB required)
npx jest --testPathIgnorePatterns=e2e-spec --forceExit

# Real-PostgreSQL HTTP E2E tests
npm run test:e2e
```

---

## 🚀 Features

- 🔐 **Authentication & RBAC** — RS256 JWT login, logout, self-registration (farmers & invite-gated extension workers), profile & password management
- 🌾 **Crop Reporting** — Case CRUD, woreda/crop lookups, Cloudinary-backed protected photos, idempotent `Idempotency-Key` mutations
- 🤖 **AI Crop Assessment** — Internal-only Gemini Vision analysis returning `successful`, `uncertain`, `unsupported`, or `failed` with confidence & reason
- 👨‍🌾 **Expert Review** — Woreda-scoped referral queue, case detail with photo/AI context, one-shot replies (`advise` or `request_clearer_photo`)
- 🔔 **Durable Notifications** — Transactional outbox delivering `WorkerReplied` events to `crop-reporting` and `notifications` with exponential backoff; FCM push to the farmer's devices, with an AfroMessage SMS alert when no device takes the push (CR-004/CR-005)
- 📊 **Reports & Excel Export** — Scoped KPI summary (pending, answered, average reply time), filtered case list, sanitized `.xlsx` export

---

## 🔑 Core Functionalities

### 1. 👥 User & Account Management (`auth`)
- Phone + password login (`+2519` / `+2517`), RS256 access tokens (60 min).
- Farmer self-registration and extension-worker registration with 8-character single-use invite codes and office approval (`npm run auth:pending` / `auth:approve` / `auth:invite`).
- Own-profile view/update (`GET/PATCH /v1/me/profile`) and rate-limited password change (`POST /v1/me/password`).

### 2. 🌾 Crop Reporting & Photos (`crop-reporting`)
- Hierarchical region → zone → woreda assignment checks and crop lookups.
- Case creation (`POST`/`PUT`/`PATCH /v1/cases`), protected server-proxied photo uploads to Cloudinary, and farmer-initiated referral (`POST /v1/cases/:caseId/refer`).
- Background job polling for AI assessment and automatic retry of queued `referral` jobs.

### 3. 🤖 Preliminary AI Assessment (`ai-assessment`)
- Internal-only service (`POST /v1/internal/assessments`) called exclusively by `crop-reporting`.
- Automatically queues expert review whenever AI confidence is uncertain, unsupported, or unavailable.

### 4. 👨‍🌾 Expert Review & Outbox (`expert-review`)
- Assigned-woreda authorization re-verified on every request (`404` on out-of-scope referrals).
- Atomic reply save + outbox write; background dispatcher delivers `WorkerReplied` to `crop-reporting` and `notifications`.

### 5. 🔔 Notifications (`notifications`)
- Idempotent event consumer storing farmer alerts with unread count and mark-as-read (`POST /v1/notifications/:notificationId/read`); device-token registration (`PUT`/`DELETE /v1/notifications/device-tokens`) for FCM push, SMS fallback via AfroMessage when push cannot reach the farmer.

### 6. 📊 Reporting (`report-management`)
- Stateless aggregation over authorized case snapshots with date/status filtering and formula-safe Excel export (`GET /v1/worker/reports/export`, capped at 5,000 rows).

*(Out of scope for current v1: email delivery, payments, Redis/message brokers, OAuth, and farmer–expert chat.)*

---

## 🧱 Technical Requirements

- **Database:** Single PostgreSQL 17 instance with 5 service-owned schemas (`auth`, `crop_reporting`, `ai_assessment`, `expert_review`, `notifications`) and 12 checksummed SQL migrations.
- **API & Errors:** REST under `/v1`, raw DTO responses, `{ items, nextCursor }` pagination, standard `{ statusCode, code, message, fieldErrors?, requestId }` error envelope.
- **Security:** `X-Service-Token` + `@AllowedCallers` on internal routes, constant-time token comparison, no secrets/photos/PII logged, rate limiting on auth & password endpoints.
- **Reliability:** DB-backed job & outbox tables with `FOR UPDATE SKIP LOCKED` leases and exponential backoff (`5s–60s`).

---

## 🖼️ Architecture Diagrams

| Backend Architecture | Component Interaction | Deployment |
| --- | --- | --- |
| ![Backend Architecture](./docs/architecture/diagrams/backend-architecture.svg) | ![Interaction](./docs/architecture/diagrams/interaction.svg) | ![Deployment](./docs/architecture/diagrams/deployment.svg) |

---

## 🛡️ License

This project is licensed under the [MIT License](./LICENSE).

---

## 👥 Team & Contributing

| Contributor | Component |
| --- | --- |
| **Habib** | `auth` (identity, JWT, registration, profile) |
| **Henok** | `crop-reporting` (cases, photos, referrals) |
| **Daniel** | `ai-assessment`, Docker Compose, CI |
| **Eyobed** | `expert-review` (queue, replies, outbox) & SCD integration |
| **Dureti** | `notifications` (event consumer, inbox) |
| **Robel** | `report-management` (summary, filtering, Excel export) |

See [CONTRIBUTING.md](./CONTRIBUTING.md) and [docs/TECHNICAL.md](./docs/TECHNICAL.md) before opening a pull request.

```bash
git clone https://github.com/adip-org/adip-backend.git
git checkout develop
git checkout -b feature/feature-name
```

---

## 🙏 Acknowledgments

- [NestJS](https://nestjs.com/)
- [PostgreSQL](https://www.postgresql.org/)
- [Cloudinary](https://cloudinary.com/)
- [ExcelJS](https://github.com/exceljs/exceljs)
- [Docker](https://www.docker.com/)
