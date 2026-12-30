# CR-014 — Alerts beyond SMS: confirm channels, close gaps, defer e-mail/WhatsApp (spec only)

| Field | Entry |
| --- | --- |
| CR ID | CR-014 |
| Date recorded | 29 December 2026 |
| Requester | Eyobed Demissie (remaining-features list, item D12) |
| Severity | Low as a record. The risk it guards against is channel creep: adding e-mail or WhatsApp by drift, with consent, cost and provider commitments nobody decided. |
| Affected repositories | `adip-backend`, `adip-mobile` (spec recorded in `adip-backend` only) |

## Change

No code change. This CR adds a spec,
`docs/superpowers/specs/2026-12-29-alerts-beyond-sms.md`, which:

- records the current alert channels — in-app inbox, OS push
  (CR-004), and server-side SMS fallback via AfroMessage (CR-005);
- proposes a single fallback order (inbox always → push if a device
  is registered → SMS only when push cannot reach the farmer);
- lists gaps in the existing channels as candidate follow-up slices:
  delivery receipts, per-channel opt-out, quiet hours, codified
  fallback behaviour, outbox retry/dead-letter, SMS template/language
  review, SMS cost controls and kill switch, worker-side alerting,
  and server-side unread count for badge accuracy;
- records **e-mail as rejected** and **WhatsApp as deferred**, each
  pending an explicit CCB decision, with the prerequisites that
  reversing either would require.

E-mail was cut by the user on 27 December 2026 ("If email is not used
on the signups drop that"); signup is phone-only and there is no
e-mail field, column, token or provider in auth. This CR does not
re-open that decision and adds no e-mail code. WhatsApp would need a
Business account/BSP, approved templates in en/am/om, stored opt-in
consent and per-message budget; none exists, and no WhatsApp code is
added.

## Reason

Item D12 of Eyobed's remaining-features list asks for "SMS / e-mail /
WhatsApp alerts". SMS is already delivered server-side under CR-005
and push under CR-004, so the remaining decision is not how to build
more channels but whether more channels are wanted at all, and
whether the existing ones are trustworthy (receipts, opt-out, quiet
hours, cost). Recording the rejection/deferral closes D12 as decided
instead of leaving it as an open invitation to add channels.

## Impact

- Requirements: none until the CCB confirms the fallback order,
  quiet hours and opt-out approach; each gap then becomes its own
  slice. Confirming e-mail/WhatsApp status changes no requirement.
- Interfaces: none in this change. No endpoint, DTO or contract
  change; `docs/contracts/openapi.draft.yaml` is untouched.
- Data: none in this change. No migration, no consent table yet.
- Tests: none; documentation only.
- Owners to review: Dureti (notifications), Eyobed (expert-review
  reply events), Henok (mobile push/badge, any new mobile package),
  Daniel (any new backend dependency).

## Evidence in Git

| Repository | Branch | What it contains |
| --- | --- | --- |
| adip-backend | `feature/alerts-spec` | This CR, the alerts spec, and a change-log row. Documentation only |
| adip-mobile | — | No change; the app still sends no SMS itself and collects no e-mail |

## Implementation status

Spec only, on `feature/alerts-spec` in `adip-backend`. Not merged.
CR-004 (push) and CR-005 (SMS) are the implemented channels this spec
describes; their own records stand as written.

## Verification

Documentation only; nothing to run. Current-state claims were checked
against `adip-mobile/AGENTS.md` and `docs/features/notifications.md`
on `develop` on 29 December 2026 (CR-004 push lifecycle, CR-005 SMS
fallback, workers never register, generic push payload). The
AfroMessage request shape still needs one live message to confirm,
as noted in the push/SMS work; this spec does not claim otherwise.

## CCB decision

| Field | Entry |
| --- | --- |
| Decision | |
| Date | |
| Members present | |
| Conditions | |
