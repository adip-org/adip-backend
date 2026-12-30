# Spec — Alerts beyond SMS: current channels, gaps, and rejected channels (D12)

Status: **proposal/record only. No code.** This spec documents the
alert channels FarmWise already has (in-app inbox, OS push under
CR-004, SMS under CR-005), the gaps worth closing in those channels,
and why e-mail and WhatsApp are **not** being added. Any new channel
or behaviour change needs the CCB decision in CR-014 first.

## Where alerts stand today

| Channel | State | Notes |
| --- | --- | --- |
| In-app inbox (Alerts tab) | Live on `develop` | Farmer-only; unread badge; tap-through to the case. Backend notifications service (port 3005, owner Dureti) persists the inbox in PostgreSQL and deduplicates worker-reply events |
| OS push (FCM) | CR-004 | Expert replies as system notifications. Farmer devices only — extension workers never register. Token registered on sign-in, removed on sign-out/account switch. Payload is generic text plus `{caseId, notificationId}`; no message content leaves the app. Off unless Firebase values are configured |
| SMS (AfroMessage) | CR-005 | Server-side only; the app sends no SMS itself. Fallback for expert replies when push cannot reach the farmer (no registered device). Request shape taken from the public AfroMessage SDK and still to be confirmed with one live message, per the push/SMS PR notes |
| E-mail | **Rejected / deferred** | See below |
| WhatsApp | **Deferred** | See below |

Signup is phone-only (+251, no e-mail field, column or token anywhere
in auth), which is the fact that shapes everything below: the phone
number is the only external address the system holds for a farmer.

## E-mail: rejected unless explicitly re-decided

E-mail was cut by the user on 27 December 2026 ("If email is not used
on the signups drop that"), and the Resend provider built for it was
dropped with it. `adip-backend/AGENTS.md` still lists e-mail among
out-of-scope features. Re-adding e-mail alerts would require, in
order: a team decision reversing the cut, an e-mail field at signup
(or a profile step) with verification, schema/DTO/endpoint changes in
auth, a mobile screen to collect and verify the address, a provider
dependency (Daniel's OK), and deliverability work (SPF/DKIM, bounce
handling). Farmers who signed up with only a phone may not have or
check e-mail at all, so e-mail would also be the weakest channel for
the actual audience. **This spec adds no e-mail code, field or
provider, and none should be added under CR-014 without a recorded
decision reversing the 27 December cut.**

## WhatsApp: deferred, not rejected forever

WhatsApp is plausible for this audience in a way e-mail is not, but it
is not a drop-in channel: it needs a WhatsApp Business account through
a BSP or Meta directly, pre-approved message templates per language
(en/am/om), opt-in consent captured and stored per farmer, per-message
pricing, and handling of the 24-hour customer-service window. None of
that exists today, and template approval lead time alone puts it
outside a quick slice. It also duplicates what SMS already does for
the one alert that matters (an expert reply is waiting). **Deferred
pending an explicit decision with budget and a BSP choice; no
WhatsApp code under CR-014.**

## Fallback order (proposed, to confirm)

For an expert reply, exactly one external alert should fire, in this
order:

1. **Inbox always** — the durable record, created regardless of other
   channels, deduplicated per reply event.
2. **Push** if the farmer has a registered device token.
3. **SMS** only if there is no registered device (or push delivery is
   known to have failed — see delivery receipts below), because SMS
   costs money per message and push does not.
4. Nothing else. No e-mail, no WhatsApp, no second SMS reminder
   without a separate cost decision.

Open point: today "no device" and "push failed" are different signals.
Treating a silent push failure as SMS-worthy needs delivery data we do
not yet collect, and risks paying for SMS to farmers who already saw
the push.

## Gaps worth closing in the existing channels

Each gap is a candidate follow-up slice; none is implemented here.

1. **Delivery receipts.** Record per-alert channel, attempt time and
   provider outcome (FCM message id / error, AfroMessage
   `acknowledge` response) so "did the farmer get it?" is answerable
   and the fallback order above can use real failure signals. Never
   log phone numbers or message bodies with the receipt.
2. **Opt-out and preferences.** A farmer must be able to stop SMS
   (including honouring a STOP reply if the provider supports inbound)
   and to turn push off in-app, per channel, without losing the
   inbox. Opt-out state lives server-side so it survives reinstall;
   transactional expert-reply alerts vs any future promotional use
   must be separate consents — there is no promotional use today and
   none is proposed.
3. **Quiet hours.** No push/SMS overnight (proposed 21:00–07:00
   Africa/Addis_Ababa) except that the inbox entry is still created
   immediately; the external alert is deferred to the end of quiet
   hours and dropped if the farmer has already read the inbox entry
   by then. Worker replies are not emergencies; waking a farmer costs
   trust. The exact window is a CCB decision.
4. **Fallback-order confirmation.** Codify the order above in the
   notifications service with tests, including: device registered but
   token stale/invalid (prune token, then SMS?), farmer read the reply
   in-app before SMS dispatch (cancel SMS), duplicate reply events
   (already deduplicated — keep it that way across channels).
5. **Dead-letter / retry policy.** Inline delivery can add seconds to
   the worker's reply POST when a downstream is down, and there is no
   dead-letter for poison events (known review flags from the
   reply-delivery PRs). Alerts should retry with backoff from the
   outbox and park after N attempts with an operator-visible record,
   not block the reply or vanish.
6. **Template and language.** SMS text must be short, in the farmer's
   language where known, and contain no symptoms, advice or personal
   data — only that a reply is waiting and how to open the app. Amharic
   and Afaan Oromo SMS wording needs native-speaker review, same rule
   as ARB strings. Sender ID registration with AfroMessage/Ethio
   telecom should be confirmed before relying on SMS in production.
7. **Cost controls.** Per-farmer and global SMS caps per day, alerting
   on spend, and a kill switch (config flag) that disables SMS
   without a deploy. Push is free; SMS is the only channel with a
   meter running.
8. **Worker-side alerts.** Workers get no push today and see work
   only in the queue. Whether new referrals should alert workers
   (push and/or SMS) is a staffing/workload decision, not a technical
   one — record it explicitly rather than letting chat (CR-012) or
   habit decide it.
9. **Badge accuracy.** The mobile unread badge undercounts beyond the
   first 20 inbox items (known flag). Server-side unread count is the
   fix; it is an alerts-correctness issue, not a new channel.

## Non-goals

- No e-mail channel, field, provider or verification flow.
- No WhatsApp integration, BSP signup or template submission.
- No marketing/promotional messaging on any channel.
- No per-message SMS for chat (see CR-012) or other high-frequency
  events; SMS stays reserved for expert replies.
- No new package on mobile (Henok's OK) or backend (Daniel's OK)
  without those approvals, if a gap above is later implemented.

## Open questions for the CCB

1. Confirm the fallback order (inbox → push → SMS-only-if-no-device),
   and whether known push failure should trigger SMS.
2. Quiet-hours window, or none?
3. SMS opt-out mechanism (in-app toggle, STOP reply, both) and who
   owns the consent record.
4. Confirm e-mail stays rejected and WhatsApp stays deferred, so the
   D12 list item can be closed as decided rather than left open.
5. Owners if gaps are approved: Dureti (notifications), Eyobed
   (expert-review reply events), Henok (mobile push/badge), Daniel
   (any new backend dependency).
