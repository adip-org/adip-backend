# Non-functional requirements (proposed)

| ID | Requirement and verification |
|---|---|
| BE-NFR-01 | Authorization: enforce role and resource/woreda scope on every public and internal operation; test cross-account and cross-woreda denial. |
| BE-NFR-02 | Privacy: synthetic data only; sanitize logs, protected photo reads, no secrets in Git or client. Review logs and configuration. |
| BE-NFR-03 | Reliability: durable saved cases and outbox, stable keys, unique constraints, retries after outage. Test duplicate/restart/replay. |
| BE-NFR-04 | Performance: ordinary local API target p95 <= 2s excluding image/AI on documented demo host; AI bounded timeout initially 10s. These are targets, not measured results; record dataset, network and actual timings. |
| BE-NFR-05 | Maintainability: strict TS, layer boundaries, typed adapters, validated DTOs and versioned contracts. Review code and build. |
| BE-NFR-06 | Deployability: six images, Compose, migration/seed, health and matching client revision. Clean setup test. |
| BE-NFR-07 | Interoperability: documented /v1 DTOs, stable errors, UTC dates, consistent event schema. Contract test. |
| BE-NFR-08 | Testability: deterministic mocks and real DB/HTTP integration evidence; no mock-only acceptance. |

Targets require team agreement; do not claim compliance before tests. See security, database and deployment guides.
