# Report Management Service (`report-management`)

Stateless NestJS microservice (port `3006`) for extension-worker reporting, KPI summary aggregation, and Excel (`.xlsx`) export across the FarmWise / ADIP backend.

## Architecture & Dependencies

- **Upstream HTTP dependencies** (internal service-to-service auth via `X-Service-Token`):
  - `auth` (`AUTH_URL`, default `http://localhost:3001/v1`) -> `GET /internal/users/:userId`
  - `crop-reporting` (`CROP_URL`, default `http://localhost:3002/v1`) -> `GET /internal/cases`
- **Database**: None (stateless aggregation; no migrations owned by `report-management`).
- **Authentication**: RS256 Bearer JWT verified via `@app/common` `JwtAuthGuard` and `@Roles('extension_worker')`. All queries are scoped to the authenticated worker's assigned `woredaIds` enforced by `crop-reporting`.

## Environment Variables

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `JWT_PUBLIC_KEY` | Yes | - | RS256 public PEM key (`\n` escaped in `.env`) |
| `JWT_ISSUER` | No | `adip-auth` | Expected JWT issuer |
| `JWT_AUDIENCE` | No | `adip-api` | Expected JWT audience |
| `REPORT_PORT` | No | `3006` | HTTP listen port |
| `AUTH_URL` | No | `http://localhost:3001/v1` | Internal/API base URL for `auth` |
| `CROP_URL` | No | `http://localhost:3002/v1` | Internal/API base URL for `crop-reporting` |
| `INTERNAL_SERVICE_CREDENTIALS` | Recommended | - | Comma-separated `service:secret` entries containing `report-management:<secret>` |
| `REPORT_SERVICE_TOKEN` | Fallback | - | Explicit shared secret if `INTERNAL_SERVICE_CREDENTIALS` is not used |
| `INTERNAL_HTTP_TIMEOUT_MS` | No | `3000` | Timeout in ms for internal `auth` / `crop-reporting` HTTP requests |

## Endpoints

- `GET /health` — liveness probe (`{ status: 'ok', service: 'report-management' }`)
- `GET /v1/worker/reports/cases` — paginated filtered case rows (`from`, `to`, `status`, `cursor`, `limit`)
- `GET /v1/worker/reports/summary` — KPI summary (`pending`, `answered`, `averageReplySeconds`) over the filtered slice (max 2,000 cases)
- `GET /v1/worker/reports/export` — streams `FarmWise-cases-YYYY-MM-DD.xlsx` (`Cache-Control: private, no-store`, formula-safe string cells, `Content-Disposition` attachment)

## Commands

Run from repository root (`adip-backend`):

```bash
# Build
npx nest build report-management

# Lint
npx eslint "apps/report-management/**/*.ts" --max-warnings=0

# Unit tests
npx jest apps/report-management/src --runInBand

# HTTP e2e tests
npx jest --config ./jest-e2e.json apps/report-management/test --runInBand

# Run locally in watch mode
npm run start:dev -- report-management
```
