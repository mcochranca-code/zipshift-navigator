# AOR and research: what the app has, what the papers say, how it could help

Status: note only. Nothing here changes behaviour; AOR stays in the app.

## 1. What AOR is in the app today

| Piece | Where | What it does |
| --- | --- | --- |
| Client tile "AOR Feedback" / "Comentarios AOR" ("Ask for help or tell us how it went.") | `client/src/pages/Home.tsx`, `client/src/lib/flowCopy.ts` | Opens the `gethelp` screen: a 3-step ask-for-help intake (needs → contact preference, optional housing status with separate SDOH consent → review). It posts to `/api/intake`. |
| Handoff outcome block | `shared/referralFlow.ts` | `AOR_OUTCOMES` = access-achieved, partial-access, alternative-provided, no-access. It also holds failure reasons (documents, hours, transit, language, capacity, wrong-information, provider-unreachable, other), document burden (none/light/high), transit feasibility, and next action. |
| Outcome ledger | `referral_access_outcomes` (see `docs/dropoff-and-access-outcomes.md`) | Append-only outcomes with barrier codes, housing-status snapshot, `connected_at`, and source (staff or client). |
| Milestone type | `server/index.ts` `LONGITUDINAL_MILESTONE_TYPES` includes `aor` | Lets the longitudinal timeline log an AOR event. |
| Research output | `GET /api/research/access-outcomes` (+ `.csv`) | Aggregate only. Small cells (1–10) are suppressed through `shared/smallCells.ts`, with complementary suppression. Each CSV download is logged and audited. Research-only sessions are limited by the allowlist in `server/researchAccess.ts`, and pseudonymous study exports need a second approver. |
| About screen | "AOR Feedback & Referral System" | Branding only. |

## 2. What the papers say

- **Paper 1, "Official Source Updated" v03 (Drive, May 12 2026)**, the updated paper. Its scope boundary says Paper 1 stays on Housing First, service-access measurement, HSAI, document burden, and ZipShift as a prototype comparison condition. It "should not absorb the full Access Outcome Reporting and Dynamic Green Book framework, which belongs in Paper 3." Paper 1 still lists **final access outcome** as a core measure, next to time to actionable contact, total steps, dead ends, redirects, clarity of eligibility, document burden count, language access, walk-in availability, and provider verification status. Its unit of analysis is the service-access task, and it excludes clinical status, trauma history, and diagnostic need. **Bottom line: Paper 1 needs an access-outcome variable, but not a client-facing AOR feature.**
- **Paper 3, "Access Outcome Reporting and the Dynamic Green Book," draft v01 (May 6 2026).** It defines AOR as an *event-level* model: one bounded attempt to move from a need to an actionable next step. It has 8 categories: access_completed, access_delayed, access_redirected, conditional_access, access_blocked, requirement_unclear, dead_end, verification_needed. Its governance rules are: no personal identifiers by default (no universal person ID, de-identified session IDs only in research mode), keep public, provider, research, and individual layers separate, aggregate with small-cell suppression for public reporting, show provenance (last verified), and let people contest records. Public-facing tools collect only *non-PHI* feedback about whether a resource was actionable.
- **"ZipShift Comprehensive Unified Research Proposal" (Google Doc, Aug 26 2026).** It still lists the AOR taxonomy and data model inside Paper 1's scope, with 6 categories (completed, delayed, redirected, conditional, blocked, unclear). Analysis happens only "if data permit." It excludes identifiable person-level data, client narratives, and post-access outcomes. **This conflicts with Paper 1 v03's scope boundary**, so Matt should say which document governs.
- **Naming drift.** The papers say "Access Outcome *Reporting*." The Brand Corrected Figure System v02 README says "Access Outcome *Registry*." The app says "AOR Feedback & Referral System." Choose one name.

## 3. How AOR data could support research (de-identified)

Every measure below is an aggregate. Each one goes through `shared/smallCells.ts` (cells of 11 or more), stays behind the research allowlist, and counts each referral once using its latest outcome. That is the same rule `/api/research/access-outcomes` already follows.

| Measure | App source | Research use |
| --- | --- | --- |
| Access-outcome distribution by service category, month, and coarse geography (county region or ZIP3, never full address) | `referral_access_outcomes.outcome` | Paper 1 "final access outcome"; Paper 3 core indicator |
| Barrier and failure-reason frequencies | `barriers_json`, `AOR_FAILURE_REASONS` | Maps to HSAI domains: documents/eligibility → clarity and document burden; hours/capacity → actionability; transit/language → accessibility; wrong-information/provider-unreachable → discoverability and verification |
| Document burden (none/light/high) × outcome | handoff `documentBurden` | Unified Proposal H2: document burden predicts access failure |
| Redirects (alternative-provided, re-refer) | outcome + `AOR_NEXT_ACTIONS` | Paper 1 "redirects" count |
| Median days to connection | `connected_at` | A proxy for "time to actionable contact" |
| Stale-record signal (wrong-information, provider-unreachable) per provider | failure reason | Dynamic Green Book freshness / verification_needed. A provider-level (not person-level) count feeds re-verification |
| Outcome by HSAI score band of the provider | join on provider id, aggregated | Proposal RQ3, HSAI → access outcome. Report only bands with ≥11 events |
| Housing status as a stratifier | only rows with `sdoh_consent` | Equity breakdowns, with complementary suppression across groups |

Never in research output: name or nickname, phone, free-text situation, contact preference, referral code, or exact timestamps tied to a provider with a small volume. Person-level analysis stays limited to the existing pseudonymous study export with second-approver sign-off.

**Small gap to close later (not done here):** the app's 4 outcomes don't line up one-to-one with the paper's 8 categories. A documented crosswalk would let exports be labelled in the paper's terms without changing what clients see: access-achieved → access_completed; partial-access → conditional_access or access_delayed; alternative-provided → access_redirected; no-access → access_blocked or dead_end. That crosswalk could be a constant in `shared/referralFlow.ts`, plus optional `requirement_unclear` and `verification_needed` codes.

## 4. Client visibility: proposed options (not implemented)

Paper 1 v03 doesn't require a client-facing AOR feature, and Paper 3 describes client-side AOR only as non-PHI feedback. Today's tile is really a help-request intake (it can take a name and phone) with an acronym in its title. The HSAI logo catalogue note sets a similar rule for research marks: use them on research and reporting screens, not on every client intake screen. Options, from least to most change:

1. **Keep as is.** The tile, the intake, and the data all stay.
2. **Plain-language client label.** Rename the tile to "Ask for help" / "Pedir ayuda" and drop the AOR mark from the client tile. Keep AOR branding in the staff, research, and About views. No data change.
3. **Flag the client tile.** For example `VITE_SHOW_AOR_CLIENT_TILE` (default on). When it's off, the Home tile hides, `gethelp` can still be reached from resource detail, and outcome capture continues through staff handoff. The data model is untouched.
4. **Move client AOR to after the referral.** On referral status, ask "How did it go?" with categorical answers only (outcome + reason, no free text). That matches Paper 3's non-PHI event model, and it separates help-seeking from research reporting.

My suggestion is option 2, with option 3 available for study sites that want the client view kept out of research. Option 4 is worth doing if Paper 3 moves toward data collection.

Sources (Matt's Drive): Matthew_Cochran_ZipShift_HSAI_Paper1_APA7_Official_Source_Updated_v03.pdf; Matthew_Cochran_ZipShift_HSAI_Paper3_AOR_Dynamic_Green_Book_Manuscript_Draft_v01.pdf; "ZipShift Comprehensive Unified Research Proposal" (Google Doc); Matthew_Cochran_ZipShift_HSAI_Brand_Corrected_Figure_System_v02.zip (README); COM-ZS-BRAND-HSAI-LOGO-CANONICAL_REFERENCE_v01.zip (catalog note).
