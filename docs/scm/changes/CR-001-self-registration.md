# CR-001 — Allow farmer and extension-worker self-registration

| Field | Entry |
| --- | --- |
| CR ID | CR-001 |
| Date recorded | 14 December 2026 |
| Requester | Habib Elias |
| Severity | High. This adds a function the current requirements list as out of scope. |
| Affected repositories | `adip-backend`, `adip_mobile` |

## Change

The requirements and the authentication feature note limit accounts to seeded farmers and extension workers. Registration, password reset, and OTP are out of scope.

The auth service now accepts two public sign-up routes:

- `POST /v1/auth/register/farmer`
- `POST /v1/auth/register/extension-worker`

A farmer selects a woreda. An extension worker submits an invite code. `GET /v1/auth/areas` returns the region, zone, and woreda list used by sign-up. The Flutter app has sign-up and an invite-code step, and routes a new session by role.

Seeded demo accounts remain. This request does not add OTP or password reset.

## Reason

The sign-up flow is already implemented and merged. This form records that difference so the CCB can accept it or require the scope to return to seeded accounts only.

## Impact

- Requirements: `docs/requirements/functional-requirements.md` still says registration is out of scope. That sentence stays until the CCB decides.
- Interfaces: two new auth routes and the areas list. Login, `/me`, and logout are unchanged.
- Tests: auth registration HTTP tests and the Flutter sign-up screens exist. This form does not mark them passed.
- Schedule: the work is already on `develop`. No new build is requested by this form.

## Evidence in Git

| Repository | Commit | What it contains |
| --- | --- | --- |
| adip-backend | `4f11a7a` | Login, session, self-registration, and identity lookup |
| adip-backend | `f9606ac` | Merge of pull request #1 into `develop` |
| adip_mobile | `b69002b` | Sign-in, session, sign-up, onboarding, and role routing |
| adip_mobile | `5052a57` | Invite-code step on sign-up |
| adip_mobile | `2ce036e` | Merge of pull request #3 into `develop` |

## Implementation status

Merged to `develop` in both repositories before this form was written.

## Verification

Not recorded on this form.

## CCB decision

| Field | Entry |
| --- | --- |
| Decision | |
| Date | |
| Members present | |
| Conditions | |
