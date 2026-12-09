# Privacy hardening (staff workflow PR 1)

What changed, from section 6 and section 8 (PR 1) of the staff and admin workflow spec.

## Small-cell suppression

- One helper, `shared/smallCells.ts`, used by every report and export. Counts of 1–10 are hidden (`null` in JSON, `<11` in CSV and on screen). Zero is shown.
- Complementary suppression: when a total stays visible and exactly one cell is hidden, the next-smallest visible cell is hidden too.
- Rates and medians are hidden whenever a count behind them is hidden.
- Report builders in `server/privacyReports.ts`:
  - `/api/staff/reports/summary`: statuses, totals and events are suppressed. Open-case and completed sums show only when none of their parts is hidden. The retired average score is gone.
  - `/api/staff/reports/field-test`: event counts, participants and each day are suppressed, with complementary suppression against the 30-day totals. Rates come from the server.
  - `/api/staff/reports/zip-demand`: the minimum is 11, up from 3.
  - `/api/research/access-outcomes` and its CSV already used 11. They now use the shared helper.
- `server/codeChecks.test.ts` fails if a report or export route skips both the helper and a second approver.

## Second-approver exports

- These row-level exports need a request and a second person's approval:
  - The identified case CSV (`/api/staff/reports/export`). It is now **agency-scoped**: it returns only `referral_cases.agency_id = <approved agency>`.
  - The pseudonymous study CSV (`/api/research/studies/:studyId/export.csv`).
- Request: `POST /api/exports/requests` with `{ exportType, agencyId | studyId, reason }`. The reason must be 10–500 characters with no identifiers.
- Decide: `POST /api/admin/export-requests/:id/approve` or `/deny`. The decider must be an administrator who is not the requester.
- Download: pass `?approval=<id>` (and `agencyId` for the case CSV). An approval is single-use, belongs to the requester, and lasts 24 hours. Without one, the export returns **403**.
- UI: `client/src/components/ExportApprovalPanel.tsx`, shown in Reports and the Research console.

## Access audit

- `access_audit` is append-only. No code path updates or deletes it, and a test enforces this.
- One middleware in `server/index.ts` writes the row before the response ends, so the write survives a serverless freeze. Classification lives in `server/accessAudit.ts`.
- It records:
  - identified case views by staff
  - export downloads, requests, approvals and denials
  - break-glass with its reason
  - account, role, MFA and invite changes, matched by route shape so routes added later are covered
  - successful and failed sign-ins (no email is stored for a failure)
- Rows hold record IDs only. Existing `admin_audit_log` `DATA_EXPORTED` rows continue.

## Retired score and adaptive branch

- Removed from:
  - YellowBook storage, the UI and the PDF
  - directory imports and seed data
  - the summary report and the client
- Migration `20261209_privacy_hardening.sql` archives the values to `retired_field_archive`.
- `20261209_privacy_hardening_drop_retired_scores.sql` then drops the columns. One `DROP` per `ALTER`. The runner skips a column that is already gone, because MySQL 8 and TiDB have no `DROP COLUMN IF EXISTS`.
- `server/codeChecks.test.ts` fails if either name appears outside the migration history.

## Intake free text (brief (e)5)

- `shared/intakeText.ts` applies to both the client and the API:
  - "Tell us more" is capped at 500 characters.
  - Phone numbers, emails, SSNs, birth dates and ID numbers are refused with a 400.
  - The name is optional, capped, and must not contain numbers or emails.
  - The phone field takes 10-digit US numbers only.
- The "ZipShift client" fallback name is gone. No name is stored as `null`.
- The case-created timeline event no longer copies the intake. It records only the needs and whether each field was given.

## Build ID

- `server/buildInfo.ts` resolves `STUDY_BUILD_ID`, else `git-<VERCEL_GIT_COMMIT_SHA[0:12]>`, else `dev-unversioned`.
- It is stamped on:
  - `field_test_events`
  - `case_events` from intake, outcomes and `/api/events`
  - `access_audit`
  - `export_approvals`

## Unchanged

- Research pseudonymisation stays fail-closed. Research and export routes return 503 without a 32-byte or longer `RESEARCH_PSEUDONYM_SECRET`, and this is tested.
