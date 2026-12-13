---
name: add-migration
description: Use when adding or changing a database table, column, index, constraint or seed data in the FarmWise PostgreSQL database. Ordered SQL migrations inside the service's own schema, plus synthetic seeds.
---

# Add a migration

Background: `docs/development/database.md` and spec v0.4 §10.3 (table list).
**Daniel owns the migration runner (`database/migrate.mjs`) and reviews migration order.**
It applies `database/migrations/*.sql` in file-name order, each in a transaction, and records a
checksum in `public.schema_migrations`; it refuses to run if an applied file was edited.

## Step 0: Decide

1. Which schema? Only your service's schema (`auth`, `crop_reporting`, `ai_assessment`,
   `expert_review`, `notifications`). `report_management` has no tables.
2. Is the table/column in the spec's table list? If not, agree it with the service owner first.
3. **Never edit a migration that has already been applied anywhere** (merged to `develop`).
   Write a new corrective migration instead.

## Step 1: File name

```text
database/migrations/<YYYYMMDDHHMM>_<schema>_<what>.sql
e.g.  database/migrations/202612121530_crop_reporting_create_cases.sql
```

One change per file. Lower-case, underscores.

## Step 2: Write the SQL

```sql
-- 202612121530_crop_reporting_create_cases.sql
CREATE TABLE crop_reporting.cases (
  id               UUID        PRIMARY KEY,
  farmer_id        UUID        NOT NULL,                 -- logical ID from auth (no cross-schema FK)
  woreda_id        UUID        NOT NULL,
  crop_id          UUID        NOT NULL REFERENCES crop_reporting.crops(id),
  symptoms         TEXT        NOT NULL CHECK (char_length(symptoms) BETWEEN 1 AND 2000),
  status           TEXT        NOT NULL CHECK (status IN ('submitted','assessed','referred','answered')),
  referral_pending BOOLEAN     NOT NULL DEFAULT false,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  referred_at      TIMESTAMPTZ NULL
);
CREATE INDEX cases_farmer_created_idx ON crop_reporting.cases (farmer_id, created_at DESC, id);
```

Rules:
- Primary keys `UUID`. Names `snake_case`. Times `TIMESTAMPTZ` (UTC).
- `NOT NULL` unless the spec says nullable. Finite values (status, role, action, outcome) use `CHECK`.
- Uniqueness rules from the spec are **database constraints**, e.g. `UNIQUE (case_id)` on
  referrals, `UNIQUE (event_id)` on notifications, `UNIQUE (actor_id, route, key)` on mutation keys.
  This is what makes retries safe.
- Foreign keys only **inside** your schema. IDs from other services are plain UUID columns.
- Add indexes for the list queries you will run (usually `owner/status, created_at, id`).
- Create/grant the service's runtime role (`adip_<schema>`) access to **its own schema only**
  (copy the `DO $$ … CREATE ROLE … $$` block from the auth migration). `migrate.mjs` enables its
  login when `<SERVICE>_DB_PASSWORD` is set in `.env`.

## Step 3: Seeds (synthetic only)

Seeds are ES modules in `database/seeds/NNN_<schema>_<what>.mjs` exporting
`default async function seed(client)` (see `001_auth_demo_accounts.mjs`). They run in a transaction
and must be safe to run twice (`INSERT … ON CONFLICT (id) DO NOTHING`).
Use the fixed fixture IDs from `docs/contracts/README.md` (farmer-a `…0001`, farmer-b `…0002`,
expert-a `…0003`, expert-b `…0004`, woreda-a `…0011`, woreda-b `…0012`, case-a `…0021`).
expert-a is assigned only to woreda-a, expert-b only to woreda-b.
Passwords are bcrypt hashes; **real demo passwords are never committed** (Habib shares them privately).
No real names, phone numbers or photos.

## Step 4: Test

1. `npm run db:migrate` on an **empty** local database, then `npm run db:seed`. Both must succeed.
2. Run `npm run db:seed` a second time: no errors and no duplicates.
3. Repository tests against the real local database for each constraint you added
   (for example, inserting a second referral for the same case fails).
4. Only ever reset a **local** disposable database. Never `docker compose down -v` on shared data.

## Done checklist

- [ ] New file, correct name and order; no applied migration edited
- [ ] Own schema only; constraints and CHECKs match the spec
- [ ] Clean empty-database run + double seed run succeed (paste output)
- [ ] Constraint tests pass; no real personal data or passwords committed
