# Parallel development and file ownership

From existing develop, Daniel confirms workspace paths, names, shared infrastructure and lockfile. Habib confirms identity contract; Henok, Daniel and Eyobed jointly agree case/assessment/referral DTOs; Dureti agrees event; Robel/Eyobed agree report filters. Review contracts and fixtures first. Start all six apps in parallel with typed fake adapters and deterministic fixtures. No feature may import another app's private code or query another service's tables.

| Owner | Exclusive app path (under src/backend/apps/) | Shared changes to coordinate |
|---|---|---|
| Habib | auth/ | auth verification, seed identities |
| Henok | crop-reporting/ | case DTO, photo storage |
| Daniel | ai-assessment/ | libs/common, workspace, Compose, CI |
| Eyobed | expert-review/ | referral and event DTO, report integration |
| Dureti | notifications/ | event payload and CI register |
| Robel | report-management/ | report filter contract and test evidence |

Each owner may add their own migrations using unique names with service prefix and ordered version; Daniel reviews migration order. Shared `libs/common`, `package.json`, lockfile, `nest-cli.json`, contracts, root Compose and CI require coordinated PR. Use repository interfaces, constructor injection, typed fake adapters in unit tests. Provide a small app README covering exact run/build/test commands, ports, env, migrations and endpoint examples. Local npm + PostgreSQL is fine; use Compose for final integration. No dummy AI result in actual release. Merge foundation first, then independently reviewed slices. Do not silently change mock semantics; bump draft contract revision and coordinate Flutter owner.

Handoff: app path, owner, reviewed PR/SHA, contract revision, actual test commands/results, image build result, migration/seed commands, unresolved issues and compatible Flutter SHA. Confirm a real end-to-end workflow before marking complete.
