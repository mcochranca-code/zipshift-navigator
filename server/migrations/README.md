# ZipShift database migrations

This directory contains source-controlled SQL migrations for schema changes that are applied to the managed MySQL database through the project migration workflow.

## How migrations run

The API applies every `*.sql` file here automatically, once per process (once per Vercel cold start), in filename order, while holding `GET_LOCK('zipshift_schema_migrations')`. Applied files are recorded in `schema_migrations (name, checksum, applied_at)`. `pnpm db:migrate` does the same on demand. The runner (`server/db/migrate.ts`) rewrites MariaDB-only clauses such as `ADD COLUMN IF NOT EXISTS` / `ADD INDEX IF NOT EXISTS` and multi-clause `ALTER TABLE` into one portable statement per clause guarded by an `information_schema` lookup, so the files stay idempotent on MySQL 8, TiDB, and MariaDB. Write new migrations with `CREATE TABLE IF NOT EXISTS` and one change per `ALTER` clause; avoid ENUMs, engine options, and MariaDB-only syntax.

`20260801_base_schema.sql` creates the core tables (`app_users`, `app_sessions`, `client_profiles`, `saved_resources`, `referral_cases`, `case_events`, `yellowbook_encounters`, `access_feedback`, `generated_reports`, `directory_resources`, `provider_operating_requirements`, `zip_search_aggregates`) so a fresh database such as TiDB Cloud Starter is complete from migrations alone. It is all `CREATE TABLE IF NOT EXISTS`, so existing databases are unchanged. `20261006_add_case_tasks_milestone_links.sql` runs after `20261006_add_longitudinal_milestone_permissions.sql` because its foreign key references `case_milestones`.

The `20260828_add_yellowbook_updated_by_role.sql` migration adds the nullable `yellowbook_encounters.updated_by_role` field. The API writes only the authenticated staff role (`admin` or `researcher`) from the server session; it never trusts a client-supplied attribution value and never stores a staff name in the patient summary card. When privacy mode is enabled, the UI intentionally renders the neutral label `Authorized staff`.

The `20260930_add_study_protocol_consent_foundation.sql` migration establishes the first research-governance boundary: studies, versioned protocol records, study memberships, versioned consent documents, participant consent decisions, and optional study/protocol links on referral cases. Apply it before using the administrator Research foundation panel or linking intake to research participation.

The `20261001_add_dictionary_instrument_manager.sql` migration adds versioned data dictionaries, variable definitions, research instruments, and instrument items. Dictionary variables and instrument items are editable only while their parent version is in `draft`; promote a version or create a new version rather than changing an active or retired definition.

The `20261002_add_care_coordination_portal.sql` migration adds optional specialist assignments on staff accounts plus care-coordination documents, typed acknowledgement signatures, and cross-team handoffs. These records are case-scoped and are separate from research-participation consent documents. The portal currently records an auditable typed acknowledgement; a legally binding electronic-signature workflow requires a separately reviewed e-signature integration.

The `20261003_add_intake_packet_library.sql` migration adds the official intake packet library, case-linked PDF metadata and managed-storage keys, file signature acknowledgements, packet assembly records, and a dedicated document audit trail. The original source PDFs are stored in managed storage and remain unmodified; completed case PDFs are uploaded through an authenticated specialist route, validated as PDFs, hashed with SHA-256, and served through short-lived signed download URLs. The current signing action is an auditable typed acknowledgement, not a legal e-signature certification.

The `20261005_add_esignature_canvas.sql` migration adds managed-storage metadata for the interactive signature canvas. Canvas signatures are captured as PNGs, SHA-256 hashed, linked to the case document signature, and recorded with a `PDF_SIGNED_WITH_CANVAS` audit event. This is an in-portal electronic signature capture with an accompanying typed acknowledgement; it should not be represented as a legally binding or regulatory e-signature without an approved e-signature provider and compliance review.

Case PDF controls use a strict `uploaded → review → signed` lifecycle. Specialist-role restrictions are enforced on both status changes and signature submission, signed and void documents are immutable, and voiding is recorded in the case document audit trail. The portal surfaces role-scoped reminders for pending privacy review and completed signatures; notification text avoids exposing document contents and reminds staff to verify minimum-necessary disclosure.

The `20261006_add_longitudinal_milestone_permissions.sql` migration adds `case_milestones` and an append-only `case_milestone_audit_events` ledger. Milestone writes are additive to the existing care portal and are permissioned as follows: administrators and care coordinators can manage all team milestones; an assigned SUD, Medical, Behavioral Health/Psych, Residential, Intake, or Peer Support specialist can manage milestones assigned to that team; researchers have read-only access; and other specialist teams cannot write or inspect another team’s restricted milestone. Open milestones can move through `in_progress`, `blocked`, `completed`, or `cancelled`; completed and cancelled records are immutable. Every create, update, completion, and cancellation also creates an existing `case_events` record for the broader timeline and notification system.

The `20261006_add_case_tasks_milestone_links.sql` migration adds a separate case-task queue linked optionally to a milestone. Task creation, status changes, completion, cancellation, and due dates are role-scoped to the assigned care team, append an existing case-event record, and synchronize an additive `task` milestone plus the specialist reminder stream. Existing referrals, handoffs, documents, signatures, and milestones remain available; tasks are an additional progress surface.

The attached `ZipShiftGuidedEntry_.pdf` is implemented as a public-facing Guided Access layer rather than a replacement for the Navigator. The new Start Here entry offers mode choice, progressive need/urgency/support questions, skip/unsure paths, adaptive presentation preferences, transparent “why this result” cards, and routes into the existing provider detail or county directory. It does not collect research consent or create a case by itself.

The `20261009_add_field_test_analytics.sql` migration adds a minimal event table for guided-start/completion/drop-off and resource-open/call/directions/website interactions. The client uses a locally generated opaque session key; no IP address, account ID, or free-text identity is stored. Admin and researcher reports return aggregate 30-day counts only. Provider detail cards now expose Spanish service descriptions plus available language and ADA/accessibility metadata, while the longitudinal task panel adds local filters for care team, due date, and urgency without changing the existing task API or workflow.

The website promo video is a deterministic 30-second 1920×1080 motion-graphics asset with exact readable messaging, ZipShift colors, resource-navigation scenes, care-coordination scenes, and a restrained ambient soundtrack. It is embedded additively on the Home screen as a native controls-enabled video; the reusable Python source is stored separately from the application bundle.

The `20261015_add_navigator_research_workflows.sql` migration adds additive `research_participant_controls` and `research_assessments` tables. Enrollment is study-scoped and requires an active granted consent; generated pseudonyms and assessment records exclude direct identifiers. Withdrawal marks participant and assessment records inactive, retention changes are auditable, and de-identified CSV exports are logged in `generated_reports`. The integrated researcher workspace now includes the existing-layout Navigator caseload with secure-chat, quiet-hours, FHIR-preview, and stage-advance actions; each meaningful action appends to the existing `case_events` ledger. The Research tab surfaces active protocol/consent versions, consent-gated enrollment, PHQ-9 and PRAPARE-aligned collection, item-9 safety flagging, assessment history, retention controls, withdrawal, and export without replacing the existing Cases, YellowBook, Reports, or Admin research foundation views.

Migrations apply automatically before the first database-backed request. To verify, check `schema_migrations` or use `SHOW COLUMNS` / `SHOW TABLES`.

## 20261016 — Research and secure form completion additions

- Added `research_instruments.scoring_rules_json` so administrators can configure study-specific scoring bands and thresholds from the existing Data Dictionary & Instrument Manager.
- Added the integrated researcher participant timeline panel with assessment completion/score history and retention horizon visualization.
- Added role-scoped researcher notifications for retention deadlines, consent-version expiry (`consent_documents.expires_at`), and completed PHQ-9 records missing the safety item.
- Added `required_signer_roles_json` to care documents and managed signature integrity metadata (`signature_storage_key`, `signature_sha256`) for client/staff dual-signature online form sections. Legacy typed care acknowledgements remain supported; newly created online intake sections require client and staff signatures.
- Added secure online structured fill-and-sign popups to each official Intake Packet Library form without changing the source PDFs or removing the existing upload/review workflow.
- Added QR codes and directory last-verified dates to branded quick-guide PDF resource cards. QR codes resolve to the provider website when available, otherwise the provider address/name.
- Added additive Privacy & Consent and Research Consent launchers on the existing landing screen. They route clients to the profile/consent flow and staff, researchers, or administrators to their existing protected workspaces/sign-in boundaries.

## 20261106 — Access outcomes and housing status (SDOH)

`20261106_add_access_outcomes_and_housing_status.sql` supports the research question "do people experiencing homelessness actually reach the services they are referred to, and what blocks them?"

- `referral_cases.housing_status` (HUD-aligned: `unsheltered`, `emergency_shelter`, `transitional_housing`, `doubled_up`, `at_risk`, `housed`, `prefer_not_to_say`), `housing_status_updated_at`, and `sdoh_consent`. Housing status is optional, editable by admins and care-team staff, and stored only when `sdoh_consent` is true; withdrawing that consent clears the value.
- `referral_cases.contact_preference` (`call`, `text`, `shared_phone_no_details`, `case_manager`, `check_back_with_code`) so people without a phone of their own are not lost after intake.
- `referral_cases.access_outcome` / `connected_at`: the current outcome, denormalized for queue views.
- `referral_access_outcomes`: append-only ledger of outcomes (`connected`, `not_connected`, `lost_contact`) with structured barrier codes (`no_transport`, `no_id`, `no_phone`, `no_address`, `hours`, `eligibility`, `waitlist`, `cost`, `documentation`, `safety`, `stigma`, `language`, `other`), the housing status at the time of the outcome, connection time, and source (`staff` or `client`). Time to connection is `connected_at − referral_cases.created_at`.

Writes are limited to administrators and staff with a care-team `specialist_role`; researchers without a care-team role read only `/api/research/access-outcomes`, which returns aggregates by housing status with cells of 1–10 suppressed (plus complementary suppression) and an aggregate-only CSV. Vocabulary and suppression rules live in `shared/accessOutcomes.ts`.

## 20261208 — Referral status lookup rate limits

`20261208_add_referral_status_lookup_limits.sql` adds `referral_status_lookup_limits (bucket_key, window_start, request_count, updated_at)` for the public `GET /api/referrals/status/:code` lookup (brief (c)5). Each row is a fixed 15-minute window for one client; `bucket_key` is a salted SHA-256 of the client IP and the day (salt: `RATE_LIMIT_SALT`, else `RESEARCH_PSEUDONYM_SECRET`), so raw IPs are never stored and keys from different days can't be linked. Rows older than a day are pruned opportunistically. `CREATE TABLE IF NOT EXISTS`, MySQL 8 / TiDB / MariaDB compatible.


## 20261209 — Agencies, staff roles, invites, MFA (staff workflow PR 2)

`20261209_add_agencies_roles_mfa_invites.sql` (MySQL 8 / TiDB / MariaDB; all `CREATE TABLE IF NOT EXISTS` and guarded single-clause `ALTER`s):

- `agencies` (program or partner; county; data-sharing agreement status and date; acknowledgement mode) with a seeded **Default agency** (`00000000-0000-4000-8000-000000000001`). Every existing case and handoff is placed in it.
- `staff_memberships (user_id, agency_id, role, team, caseload_cap)`, one row per agency. `role` is one of the 10 roles in `shared/permissions.ts`; `team` is an attribute. **Backfill (safe default mapping):** `admin` → `org_admin`; `peer_support_specialist` → `peer`; `intake_specialist`/`care_coordinator` → `navigator`; other specialists → `clinical` (team kept); research-only → `researcher`.
- `invites` (single-use, SHA-256 token hash, 72 h, role/agency/team preset). Admin-typed passwords are gone: `POST /api/staff/users` and `POST /api/admin/users/:id/reset-password` were removed.
- `staff_mfa_factors` (TOTP secret, AES-256-GCM with `MFA_ENCRYPTION_KEY`), `staff_mfa_recovery_codes` (10, hashed, single-use), `mfa_challenges` (5-minute second-step tokens).
- `app_sessions.last_seen_at`, `mfa_verified_at`, `is_staff`: staff sessions are 12 h absolute and 30 min idle; client sessions are unchanged.
- `app_users.failed_login_count`, `locked_until`: 5 failed sign-ins (password or MFA code) lock the account for 15 minutes.
- `referral_cases.agency_id`, `care_team_handoffs.from_agency_id` / `to_agency_id`: case scoping and partner-agency handoffs.
- `break_glass_grants` (org admin, one case, typed reason, 1 hour) and `staff_notifications` (supervisor alerts).
- Stored `brandColor` `#159d92` (3.35:1) is rewritten to `#0d8077` (4.80:1).

See `docs/staff-roles-and-access.md` for the matrix, the routes, and first-admin setup.

## 20261210 — Handoff state machine (staff workflow PR 3)

`20261210_handoff_state_machine.sql` (MySQL 8 / TiDB / MariaDB; `CREATE TABLE IF NOT EXISTS` only; translated to `db/cockroach-migrations/20261210_handoff_state_machine.cockroach.sql`):

- `handoffs`: one row per handoff on a case (several in sequence via `sequence_no` / `previous_handoff_id`). The worker's type (`self`, `cold`, `warm`, `accompanied`, `closed_loop`), the derived research code (provisional), the state, and **one timestamp column per state** (`sent_at` … `closed_at`), each written once (the `UPDATE` requires the column to be empty and the state to be the expected one). Reasons are codes (decline, TE10 dead end, who withdrew, close reason). There is no free-text column, so no new PHI.
- `handoff_events`: append-only, one row per transition, with actor user, role and kind (`sender`, `receiver`, `sender_confirmed`, `client`, `ack_link`), occurred/recorded times, `build_id`, an idempotency key (unique per handoff) and the derived mappings. Application code only inserts (test-enforced).
- `work_items`: owned work (owner user, or agency/team, or role), `due_at` and `escalate_at` (2× the timer) for each step a state waits on, the 30-day closure prompt, the sender's "close the loop" item, and a directory report after a dead end. PR 4 builds "My day" on it.
- `handoff_ack_links`: single-use acknowledgement links for off-platform agencies. Only the SHA-256 of the token is stored; links expire after 7 days; issuing a new link revokes the old one.

Partner intake's case scope (`agency_handoffs`) now also covers cases with a sent (non-draft) handoff addressed to their agency. See `docs/handoffs.md` for the states, owners, timers, mappings (code lookup, FHIR SDOHCC Task, HUD 4.20, outcome ledger, CE/HMIS closure codes) and the CA-510 closure-code report.

## 20261213 — Fillable intake PDFs

`20261213_intake_pdf_flow.sql` repoints the ten `intake_packet_forms.storage_url` values at the blank PDFs now shipped at `/forms/intake/<file>`, and adds `intake_form_sessions` (draft field values, signature document, completed file, handoff) and `intake_handoff_documents` (which completed forms went with a handoff, and why others were held back). See `docs/intake-pdf-flow.md`.

## 20261226 — Pathway-audit task events

`20261226_pathway_audit_attempts.sql` adds `pathway_audit_attempts` (The Route to Help, Appendix D3): one row per rater per audit attempt, scoped to a study (`study_id` → `studies`, cascade), with scenario, listing (service), channel, attempt date, start/end and elapsed seconds, the ordered event sequence (JSON), contact status, requirement encountered, redirect destination, capacity observed, `actionable_contact`, `dead_end`, failure reason, missingness code, condition, tool (build) and protocol versions, a redacted note, `recorded_by` and `created_at`. Two raters coding the same attempt share `attempt_key` and differ by `rater_id`. Application code only inserts, so adjudications never erase original ratings. No client or participant data. Routes: `GET/POST /api/research/studies/:studyId/pathway-audits` and `GET …/pathway-audits.csv` (study-membership scoped; `research.study` or `coding.blind`; the CSV also needs a second-approver `pathway-audit-csv` export approval). `CREATE TABLE IF NOT EXISTS` only; translated to `db/cockroach-migrations/20261226_pathway_audit_attempts.cockroach.sql`.

Listing problem reports need no migration: they stay in `work_items` (kind `directory_report`, added in 20261210), with an optional redacted `note` in `payload_json`; resolving sets `state = 'done'` with `completed_at` / `completed_by`.
