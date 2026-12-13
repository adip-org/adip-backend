# Backend verification plan

Unit test domain functions and services with fake repositories/adapters; repository tests use disposable PostgreSQL with real constraints. Supertest for HTTP guards, DTO validation and errors; cross-service acceptance through Compose with both role accounts. No live private data. Fixture photos public/licensed or synthetic, document source/license and hash; do not invent real AI accuracy. Use deterministic fake provider in unit tests and real provider in final demo. Record actual versions, commands, results, PR/SHA and sanitized screenshots. No tests executed by this package.

| ID | Scenario | Expected result |
|---|---|---|
| T01 | Valid farmer/expert, wrong password, expired JWT | Correct identity/role; invalid 401 |
| T02 | Farmer B accesses farmer A case/photo, worker route | No data; 404/403 |
| T03 | Case saved then valid photo, invalid type/size/dimensions | Saved case; valid durable upload; invalid 400/413/415 |
| T04 | Repeat same UUID/key; different payload; interrupted upload | Same result once; conflict; reconcile saved state |
| T05 | Real supported crop sample | Preliminary result, no fabricated confidence |
| T06 | Uncertain/unsupported/failed AI and manual review; retry | Retained case; one referral; monotonic state |
| T07 | Expert A/B assigned areas; wrong role/area | Only authorized queue/details/replies |
| T08 | Reply transaction and dispatch; downstream outage/restart | Durable reply, same event ID; crop status then inbox |
| T09 | Event replay and mark-read twice | One correct notification; stable read state |
| T10 | Other farmer notification access | No data or mutation |
| T11 | Filter dates/status/woreda; compare XLSX rows and summary | Same dataset; correct counts and average, null if none |
| T12 | Clean Compose install, migrations, six images, contract checks, logs, health and real Flutter run | Reproducible and scoped; record actual latency and limitations |

Report template: test ID, preconditions/fixture, steps, expected, actual, pass/fail/not run, timestamp, tester, backend SHA, Flutter SHA, evidence link and issue/CR. Audit independently where practical. Use `npm ci`, named Nest build, actual Jest configs, HTTP/Compose commands verified by Daniel; do not assume unimplemented script names.
