# Handoffs: state machine, owners, timers and mappings (staff workflow PR 3)

ZipShift is an informatics-based intervention strategy that supports navigators. The handoff model records what happened to a referral so the person who referred can close the loop. It makes no claim that it improves access, and nothing in it scores people or ranks providers.

## Types and research codes

The worker picks the type: `self`, `cold`, `warm`, `accompanied` or `closed_loop` (only to an onboarded partner with a status-return process). The research code (RtH B5: passive, unverified, warm, closed-loop; accompanied logged as a warm subtype) is derived, never typed. Loop tracking is on for any type sent to an onboarded partner.

**Every research code and closure code is a provisional code.** The reliability gate is Cohen's κ with a point estimate ≥ .70, its 95% CI reported, on at least 30 double-coded units. Until PR 6 shows the gate is met, the API returns `reliabilityStatus: "provisional"` and the UI and CSV carry the "Provisional code" label.

## States and owners

```
draft → sent → received → accepted → contact_made → service_started ─┐
                 └─► declined(reason)    └─► dead_end(reason) ─────────┤
withdrawn(client|sender) from any open state                           └─► closed(close_reason)
lost_contact from any open state after draft, only once a follow-up is overdue (never automatic)
```

| Step | Who records it | Timer (business time; urgent) |
|---|---|---|
| sent | Sender | – |
| received | Receiving agency (1 tap, or the partner link); the sender only for an off-platform agency, with how it was confirmed | 1 day (4 h) |
| accepted / declined | Receiving agency; decline needs a reason (capacity, eligibility, not our service, could not reach, client declined, other) | 2 days (1 day) |
| contact_made | Receiver, sender, or the person ("I got the help" on their own referral) | 3 days (1 day) |
| service_started / dead_end | Receiver, or the sender on confirmation; dead end needs a TE10 reason | 14 days |
| closed | Sender only | Prompt at 30 days; lost contact is suggested, never set |

A receiver can accept or decline straight from `sent`: that is recorded as two steps (received, then the decision). Every other jump answers 409. A missing reason answers 400. A step for the other side answers 403; a handoff outside the caller's scope answers 404. Business time is Monday–Friday 08:00–17:00 Pacific (holidays not modelled); agency-configurable timers come later.

Retries are safe: a transition sent again with the same `idempotencyKey` answers 200 with `replayed: true` and writes nothing.

## Mappings (written by each transition, so nobody enters them twice)

| State | Code lookup | FHIR SDOHCC Task | HUD 4.20 result | Outcome ledger | CE/HMIS closure code |
|---|---|---|---|---|---|
| draft | received | draft | – | – | – |
| sent | received | requested | – | – | referral sent |
| received | in progress | received | – | – | referral sent |
| accepted | in progress | accepted | – | – | referral accepted |
| contact_made | in progress | in-progress | – | – | referral accepted |
| declined | outcome recorded | rejected | provider rejected | not connected + mapped barrier | declined by provider |
| service_started | outcome recorded | completed | client accepted | connected (`connected_at` = `service_started_at`) | service begun |
| dead_end | outcome recorded | failed | – | not connected + barrier | not completed |
| withdrawn (person) | outcome recorded | cancelled | client rejected | not connected | declined by client |
| withdrawn (sender) | in progress (re-routed) | cancelled | – | – | withdrawn by sender |
| lost_contact | outcome recorded | cancelled | no result | lost contact | lost contact |

The public code lookup never shows an agency or a reason: it reads only `referral_cases.status` and `access_outcome`. Capacity, eligibility and information failures stay distinct (C6).

## Routes

| Route | Capability (route policy) | Notes |
|---|---|---|
| `GET /api/staff/cases/:caseId/handoffs` | case.view | Partner intake sees only handoffs to its agency |
| `POST /api/staff/cases/:caseId/handoffs` | handoff.create | Creates and (unless `send: false`) sends |
| `GET /api/staff/handoffs/:handoffId` | case.view or handoff.respond | With its event history |
| `POST /api/staff/handoffs/:handoffId/transitions` | handoff.create, handoff.respond or outcome.record | Owner rules above |
| `GET /api/staff/handoffs/:handoffId/packet` | case.view or handoff.respond | Auto-filled packet (R11) |
| `GET /api/staff/handoffs/:handoffId/try-next` | handoff.create | Same need, alphabetical, never ranked |
| `POST /api/staff/handoffs/:handoffId/ack-link` | handoff.create | Off-platform agencies only |
| `GET /api/staff/work-items` | case.view or team.view | Own items, overdue first; supervisors also get the 2× team queue (no per-worker rates) |
| `GET`/`POST /api/handoff-ack/:token` | public | Single use, 7 days |
| `GET /api/research/handoff-closure(.csv)` | reports.aggregate | Suppressed aggregate; researchers allowed |

The incoming queue (`GET /api/staff/handoffs/incoming`) now lists state-machine handoffs waiting on the agency (sent or received) alongside care-team handoffs.

## Packet and partner link

The packet holds the service, the verified contact with its last-verified date, requirements and accepted alternatives, the next step, the contact preference and the referral code. Name and phone are added only for an onboarded partner with a signed data-sharing agreement **and** the person's recorded consent. A sensitive-location listing never gets an address.

An off-platform agency gets a signed, single-use link (`/?ack=…`) that expires in 7 days and shows only the referral code, the service requested and the sending agency, with Acknowledge, Accept and Decline (with reason). The packet opens only after signing in. Only the token's SHA-256 is stored, and the access audit names the handoff (via `res.locals.auditTargetId`), never the token.

## Intake documents on a handoff

Completed, signed intake forms can travel with a handoff (`POST /api/care-portal/cases/:caseId/intake-handoff`), which creates the handoff through the same code as `POST /api/staff/cases/:caseId/handoffs`. Minimum-necessary and 42 CFR Part 2 rules decide which forms go; the packet lists them under `intakeDocuments`. See `docs/intake-pdf-flow.md`.

## Access audit

New `access_audit` actions: `HANDOFF_VIEWED`, `HANDOFF_PACKET_VIEWED`, `HANDOFF_CHANGED`, `HANDOFF_ACK_LINK_ISSUED`, `HANDOFF_ACK_LINK_VIEWED`, `HANDOFF_ACK_LINK_USED`, `HANDOFF_ACK_LINK_REFUSED`. The incoming queue and work items log as `CASE_LIST_VIEWED`; the closure CSV as `EXPORT_DOWNLOADED`.

## CA-510 closure-code report (addendum M-2)

`/api/research/handoff-closure` returns, for handoffs sent in a month range, the CE stage funnel (referral sent ⊇ accepted ⊇ service begun), the final closure code, the HUD 4.20 referral result and the research-code mix, shaped for a Stanislaus CSA (CA-510) data-sharing comparison. Every cell goes through `suppressCells()` (1–10 hidden, complementary suppression, and a value shown in two tables is hidden in both). Supervisors see their own agency; researchers and org admins see the program. The CSV carries `reliability_status` on every row.

The HHAP figure (Jan 2023–Jun 2025: 6,456 connected, 1,181 housed, 18.3%) is shown as **context only, never as a referral rate**: it sits in its own `context` row with an empty value column and in a separate "Context only" box in the UI, because its population, definitions and denominator differ from ZipShift handoffs.
