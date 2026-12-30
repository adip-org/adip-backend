# CR-012 — Case-scoped farmer ↔ extension-worker chat (spec only)

| Field | Entry |
| --- | --- |
| CR ID | CR-012 |
| Date recorded | 29 December 2026 |
| Requester | Eyobed Demissie (remaining-features list, item D9) |
| Severity | Low as a record; high if built without a decision. Chat is explicitly out of scope today, so this CR records the proposal and the decision needed — it does not bring chat into scope by itself. |
| Affected repositories | `adip-backend`, `adip-mobile` (spec recorded in `adip-backend` only) |

## Change

No code change. This CR adds a design spec,
`docs/superpowers/specs/2026-12-29-case-chat.md`, proposing one
message thread per case between the case's farmer and the extension
worker holding its referral — no general inbox, no DMs, text only,
closing a fixed window after the case is answered — together with the
moderation, notification, retention and workload questions that must
be answered before any implementation.

Chat is named out of scope in `adip-mobile/AGENTS.md` ("Never build
out-of-scope features: OTP, SMS, offline sync, payments, chat") and in
the 29 December 2026 handoff plan ("Out of scope unless a change
request (CR) brings it in: OTP, offline sync, payments, chat", item
D9: "Explicitly out of scope in `AGENTS.md`. Ask before any work.").
This CR is that ask, in written form. Until the CCB decision below is
recorded as approved, chat stays out of scope and no chat code,
contract change, package or schema may be added under this CR.

The spec recommends trying structured follow-up rounds first (one
farmer question reopening the referral, reusing the CR-006 pattern)
and adopting chat only if open-ended conversation is demonstrably
needed.

## Reason

The farmer–worker exchange is currently one structured reply per
referral round (`advise` / `request_clearer_photo`). Follow-up
questions have no in-case path, so context is lost to a new report or
to contact outside the app. Eyobed's remaining-features list (D9)
asks for chat; because it was deliberately excluded from v1, it needs
an explicit CCB decision rather than incremental implementation.

## Impact

- Requirements: none until approved. If approved, a follow-up
  implementation plan and contract change
  (`docs/contracts/openapi.draft.yaml`, version bump) are required,
  plus moderation ownership (depends on D8 admin work) and retention
  alignment with D13 (account deletion / data export).
- Interfaces: none in this change. No endpoint, DTO or status added.
- Data: none in this change. No migration.
- Tests: none; documentation only.
- Owners to review: Eyobed (expert-review), Henok (farmer features,
  any new mobile package), Dureti (notifications interplay), Daniel
  (any new backend dependency).

## Evidence in Git

| Repository | Branch | What it contains |
| --- | --- | --- |
| adip-backend | `feature/chat-spec` | This CR, the case-chat spec, and a change-log row. Documentation only |
| adip-mobile | — | No change; chat remains out of scope in its `AGENTS.md` |

## Implementation status

Spec only, on `feature/chat-spec` in `adip-backend`. Not merged, and
not implemented anywhere.

## Verification

Documentation only; nothing to run. The out-of-scope wording was
checked against `adip-mobile/AGENTS.md` on `develop` on
29 December 2026.

## CCB decision

| Field | Entry |
| --- | --- |
| Decision | |
| Date | |
| Members present | |
| Conditions | |
