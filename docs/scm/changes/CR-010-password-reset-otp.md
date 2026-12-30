# CR-010 — Forgot/reset password with SMS one-time code (AfroMessage)

| Field | Entry |
| --- | --- |
| CR ID | CR-010 |
| Date recorded | 29 December 2026 |
| Requester | Eyobed Demissie (remaining-features list, item D7) |
| Severity | High for locked-out users. OTP was explicitly out of v1 scope; there is currently no way back into an account with a forgotten password. |
| Affected repositories | `adip-backend`, `adip-mobile` |

## Change

Two public auth endpoints (owner: Habib, auth):

- `POST /auth/password-reset/request` `{phone}` → always `202` with the
  same generic body ("If this phone number is registered, a reset code has
  been sent by SMS."), for registered, unregistered, malformed,
  rate-limited and provider-unconfigured numbers alike. When the phone
  belongs to an active account and AfroMessage is configured, the auth
  service calls AfroMessage `GET /api/challenge` (`to`, `len=6`, `t`
  template, `ttl=600`, `sender`/`from` when configured) with the same
  Bearer key as CR-005 (`AFROMESSAGE_API_KEY` /
  `AFROMESSAGE_IDENTIFIER_ID` / `AFROMESSAGE_SENDER_NAME` /
  `AFROMESSAGE_BASE_URL`) and stores only the returned verification id
  (`vc`) server-side. The code itself is never stored, logged or returned.
- `POST /auth/password-reset/confirm` `{phone, code, newPassword}` → `204`
  after AfroMessage `GET /api/verify` (`to`, `code`, `vc`) accepts the
  code and the bcrypt hash is replaced. Unknown, expired, exhausted and
  wrong codes all return one generic `401 INVALID_RESET_CODE`.

Abuse controls: per-IP throttling on both routes (5/min request,
10/min confirm, the existing ThrottlerGuard), per-phone 60-second
cooldown and 5 requests/hour, 10-minute code expiry, 5 confirm attempts
per challenge. A rate-limit row is kept for every phone (keyed by SHA-256
of the normalized number, so the table is not a phone list), including
unregistered ones, so neither the response nor the limits reveal whether
a phone is registered. Pending-approval and suspended accounts get no
code (same generic answer). Existing access tokens are not revoked on
reset, matching the current logout behaviour; revocation is a separate
decision.

When AfroMessage is not configured the provider is a no-op: requests are
accepted generically and send nothing, confirms fail generically. Local
and CI runs therefore need no AfroMessage account.

Mobile: "Forgot password?" on A01 login opens a minimal two-step screen
(phone → code + new password) reusing the auth repository, phone field
and password rules; the fake repository accepts the demo code in mock
mode. The screen shows the same generic wording as the API and never
says whether the number is registered.

Contract: `docs/contracts/openapi.draft.yaml` 0.4.0 → 0.9.0 (0.5.0–0.8.0
are taken by parallel unmerged slices; renumber on merge if needed). Two
new paths and three schemas.

## Reason

Phone + password is the only sign-in. A forgotten password currently
means a lost account (and, for a farmer, lost case history), which the
team decided to solve with AfroMessage SMS, already adopted for CR-005.

## Impact

- Requirements: D7 from the remaining-features list (Section 2, excluded
  from v1, hence this CR). OTP is used for password reset only; sign-up
  and login stay password-based.
- Interfaces: two new public endpoints. No existing contract changes.
- Data: migration `202612290300_auth_password_reset_challenges.sql` adds
  `auth.password_reset_challenges`. No existing rows touched.
- Config: no new env names; the auth service reads the existing
  `AFROMESSAGE_*` variables (compose `env_file` already shares `.env`).
- Security review points: enumeration safety above; `vc` never leaves
  the server; key/phone/code/password never logged; provider errors are
  swallowed into the generic answers.
- Live verification still needed: the AfroMessage challenge response
  shape (`vc` location) and the `t` template placeholder are read
  defensively from the public SDK and must be confirmed with one live
  message on a real account before this is relied on, exactly like
  CR-005's send shape.
- Tests: backend unit tests with a fake OTP provider cover generic
  answers, cooldown/hourly cap, expiry, attempt counting, password
  replacement and the AfroMessage request shapes. No live AfroMessage
  calls, no e2e/database run for this change.
- Owners to review: Habib (auth), Henok (mobile auth screens/router).

## Evidence in Git

| Repository | Branch | What it contains |
| --- | --- | --- |
| adip-backend | `feature/password-reset-otp` | Reset endpoints, AfroMessage OTP provider, rate limiting, migration, contract 0.9.0, this CR |
| adip-mobile | `feature/password-reset-otp` | Forgot-password link + reset screen, repository methods, fake support, en/am/om strings |

## CCB decision

| Decision | Date | Decided by |
| --- | --- | --- |
|  |  |  |
