# Proposed system architecture

![Architecture](diagrams/backend-architecture.svg)

Six independently deployable NestJS apps in one workspace and one PostgreSQL instance with isolated service schemas/runtime roles. Flutter calls five public REST services on `/v1`; AI 3003 and service-only routes are internal. No separate Next.js frontend. No gateway, Redis, broker or cloud platform is needed for local course delivery. Local storage belongs to crop reporting; AI receives an authorized internal image stream. Shared library is compiled into each image, not another deployable component.

| Component | Provides | Requires | Owns |
|---|---|---|---|
| Auth | Login, session, identity/assignment lookup | DB | users, areas, worker assignments |
| Crop reporting | Case, photo, lookup, referral request, scoped case query | Auth, AI, review | crops, cases, photos, durable work |
| AI | Assessment API | Crop photo interface, AI provider | assessment attempts and results |
| Expert review | Referral queue, replies, referral creation, scoped reply query, WorkerReplied | Auth, crop | referrals, replies, outbox |
| Notifications | Inbox, read status, event receiver | Auth, WorkerReplied | notifications, event deduplication |
| Reports | Filtered case list, summary, XLSX | Auth, crop, review | no shared schema reads; stateless |

## Interaction and data flow

![Interaction](diagrams/interaction.svg)

Crop case saved first; photo stored and metadata committed before durable assessment job. Stable attempt ID permits retries without duplicate business effect. Worker checks state/owner; AI returns result or uncertainty/failure. Crop stores result snapshot then creates referral via idempotent review API. If review unavailable, keep submitted with pending referral indicator and retry; only set referred after confirmed referral. Expert reply persists with outbox; dispatch case projection first, then notification with same event ID and separate delivery flags. Notification deduplicates; case detail reflects answer before notification opens it. No cross-service transaction or guaranteed exactly-once transport. Reconcile failed/ambiguous requests using IDs. See [contracts](../contracts/README.md) for proposed wire values.

## Deployment and SCD evidence

![Deployment](diagrams/deployment.svg)

Service ownership does not equal independent SCD participation: Robel is SCM-only, Eyobed integrates reports. The six-image design requires actual Dockerfiles, builds, Compose and test evidence. Formal UML provided/required ball-and-socket view remains in project design document; update if interfaces change. These diagrams are design, not proof of working code. Optional Google Cloud/Power BI only after core delivery and explicit selection.
