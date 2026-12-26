# Research alignment, December 2026

How ZipShift Navigator maps to the two current research sources, what this update added, and what is still open.

- **The Route to Help** (thesis rewrite): Section 6 "Design implications for ZipShift and the Dynamic Green Book", the methods list (double coding, explicit missing codes, append-only observations), and Appendix D2 (service-record fields) and D3 (task-event fields).
- **Paper Walls** (deck), slide 27: navigation tools should carry the paper. **Find**: one place, plain language at a 5th-grade level, many languages. **Qualify**: pre-screen, list documents up front. **Get there**: transit, hours, phone and text, offline-friendly. **Keep it**: renewal reminders and warm handoffs; measure connection, not "closed".

The app follows The Route to Help where it differs from the older unified proposal. In particular, it reports domain profiles and never a single composite access score (Route to Help §7: "Domain profiles may not support a single composite").

## Requirement map

| Research requirement | Source | Implementation | Status |
| --- | --- | --- | --- |
| Every record names its source and last verification date | RtH §6; D2 `source_url`, `source_capture_date` | Directory listings carry `sourceUrl`, `accessDate`, provenance and "may be out of date" label (`shared/directory.ts`, `CountyResourceDirectory`) | Done (earlier) |
| Every record has a route for reporting errors | RtH §6; D2 `correction_route` | **New:** "Report a problem with this listing" on every record, with reason and an optional short note; personal details stripped (`shared/redact.ts`); stored server-side in `work_items` (`directory_report`) with listing id, reason, time | Done |
| Error-correction time and discrepancy tracking | RtH §6 prototype metrics | **New:** steward queue in the staff/admin Service directory section (`ListingReportsPanel`, `GET/PATCH /api/staff/directory/reports`) with open/resolved status; `created_at` and `completed_at` give correction time per report | Done (queue and timestamps); a correction-time report is not built yet |
| Show uncertainty and the age of information, no real-time claims | RtH §6 | "Public source, not staff-verified", accessed date, "call before you go" | Done (earlier) |
| Public eligibility and documents before contact | RtH §6; Paper Walls "Qualify" | What-to-bring panel, document levels, "not stated" instead of blanks | Done (earlier) |
| Transit, hours, phone, offline-friendly | Paper Walls "Get there" | Open-now state, bus route, tap-to-call, offline banner and service worker | Done (earlier) |
| Offline writes are not lost | Paper Walls "Get there" | **New:** field-tools offline queue replays to `POST /api/events` (idempotency key = queued item id) before clearing; failures stay queued with the reason, with Retry and Discard in the dock (`client/src/lib/offlineQueue.ts`) | Done for case-linked items. Capacity reports have no sync route yet and stay queued; the prototype SOAP/handoff modals still use a demo case number, so they stay queued until wired to a real case |
| Renewal reminders | Paper Walls "Keep it"; procedural disenrollment | **New:** listing follow-up and benefit-renewal reminders (Medi-Cal, CalFresh, CalWORKs, GA, SSI/SSP, other) with lead time; downloadable `.ics`; session-only (device only with "Remember on this device"); no network calls (`shared/reminders.ts`, `client/src/lib/reminders.ts`, `RemindersPanel`) | Done. Push or text reminders would need an account and consent, and are not built |
| Measure connection, not "closed" | Paper Walls "Keep it" | Access outcomes ledger and handoff state machine with closure codes | Done (earlier) |
| Pathway-audit task events | RtH D3 | **New:** `pathway_audit_attempts` (migration `20261226`), `POST/GET /api/research/studies/:studyId/pathway-audits`, CSV export with D3 column names (second approver required, like every row-level export), `PathwayAuditPanel` in the Research section; study-membership scoped; researchers and research coders | Done |
| Distinguish a page view from a completed contact; keep technical failures | RtH D3 | Event types include `page_view`, `call_answered`, `technical_error`; `contact_status` and `actionable_contact` are separate fields; failed attempts are stored, never dropped | Done |
| Event sequence unique and time-ordered | RtH D3 | Validator rejects duplicate sequence numbers and out-of-order times; a step without a time keeps its sequence number and blank time | Done |
| Explicit codes for unknown / not disclosed / not applicable / unavailable / not verified | RtH methods 5 | `missingness_code` with those five values | Done |
| Double-code a sample and report agreement by item | RtH methods 6 | `rater_id` on every row; per-item percent agreement and Cohen's kappa for the first coding by the two lowest rater IDs on each attempt (`interRaterAgreement`) | Done. Confidence intervals for kappa are not computed yet |
| Adjudications do not erase original ratings | RtH methods 6 | Rows are insert-only; an adjudication is a new row and is excluded from the agreement calculation | Done |
| Retain both observations when repeating (source drift) | RtH methods 7 | Each re-audit is a new attempt row; directory batches are additive only | Done |
| Redact personal data from captured text | RtH D2/D3 `notes_redacted` | Notes and redirect text pass through `redactPersonalDetails` before storage | Done |
| Domain-profile wording, no composite score | RtH §7 | No retired composite-score copy remains in the client UI (checked 2026-12-26); the retired score columns were archived and dropped in `20261209` and a code check keeps the name out of the codebase. The two internal mentions of "composite" are the handoff state machine's received+decision step, not a score | Done; nothing to change |
| D2 service-record fields not yet modelled | RtH D2 | Listings do not yet carry `organization_id` / `program_id` / `location_id` splits, `eligibility_code`, `capacity_asof`, `privacy_notice`, `coder_id`, `codebook_version`, `adjudication_status` | Open |
| Plain language at a 5th-grade level | Paper Walls "Find" | Readability check (warnings above grade 8) runs in tests; new copy written short | Partly done |
| Many languages | Paper Walls "Find" | English and Spanish only | **Open: see TODO** |

## TODO: more languages need human translation

Paper Walls calls for the resource finder in many languages at about a 5th-grade reading level. ZipShift ships English and Spanish only. **Do not machine-translate the UI.** Each new language (for Stanislaus County, likely candidates include Punjabi, Hmong, Arabic, Assyrian, Vietnamese, Tagalog and Portuguese; confirm with county threshold-language data first) needs a human translator, plain-language review at about grade 5, and review by speakers from the community. New copy tables should keep the `{ en, es, ... }` shape used in `shared/directoryText.ts` so the coverage tests extend to each language.

## Privacy notes for this update

- Listing reports store no reporter identity (no account, IP or device id). The optional note is limited to 280 characters, and emails, Social Security numbers, card-like numbers, dates of birth and phone numbers are removed before storage. A phone number is kept only on a "phone number is wrong" report, where it is the correction.
- Reminders never leave the browser. They follow the existing session-only model and are wiped by End session.
- Pathway-audit rows describe auditors' attempts on public routes, not people. The CSV export still follows the repo rule for row-level exports: a request, a second administrator's single-use approval, and an audit entry (`pathway-audit-csv` export type). Requesting it needs `research.export` and study membership.
- Directory stewards are research-tier accounts, so the two steward-queue routes were added to the research-tier allowlist (`server/researchAccess.ts`); the capability check still limits them to `directory.edit` / `admin.manage`. Research coders can now list the studies they belong to (`GET /api/research/studies`) so they can record codings.
