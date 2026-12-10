# Staff roles, agencies, MFA and invites

Staff workflow spec, PR 2. Code: `shared/permissions.ts` (matrix), `server/routePolicy.ts` (every route → capability), `server/caseScope.ts` (case scoping), `server/mfa.ts` (TOTP), migration `server/migrations/20261209_add_agencies_roles_mfa_invites.sql`.

## Roles (one membership per agency)

| Capability | Peer | Navigator | Outreach | Clinical | Supervisor | Partner intake | Steward | Researcher | Research coder | Org admin |
|---|---|---|---|---|---|---|---|---|---|---|
| See cases (identified) | own | own | own | own | team (agency) | handoffs to own agency | – | – | – | break-glass |
| Quick-log contact | ✓ | ✓ | ✓ | ✓ | – | – | – | – | – | – |
| Encounter note | lite | ✓ | lite | ✓ | – | – | – | – | – | – |
| Clinical forms (ASAM, PHQ-9, TB, Part 2) | ✗ | ✗ | ✗ | own team | – | – | – | – | – | – |
| Create handoff | ✓ | ✓ | ✓ | ✓ | ✓ | – | – | – | – | – |
| Accept / decline | – | own agency | – | own team | ✓ | ✓ | – | – | – | – |
| Record outcome | ✓ | ✓ | ✓ | ✓ | ✓ | own | – | – | – | – |
| Reassign | – | – | – | – | ✓ | – | – | – | – | ✓ |
| Aggregate reports | – | – | – | – | team | – | – | ✓ | – | ✓ |
| Pseudonymous study records / export | – | – | – | – | – | – | – | study member | – | approver |
| Users, agencies, invites, settings | – | – | – | – | – | – | – | – | – | ✓ |

`shared/permissions.test.ts` checks every cell of this table; `server/staffAccess.test.ts` calls every capability route as every role and fails on any mismatch. Two rows not in the spec table: `research.enroll` (navigator, clinical, supervisor) for linking a consented case in their own scope to a study, and `case.export` for the identified case CSV (supervisor: own agency only; org admin: any agency), which always also needs a second administrator's approval (PR 1).

**How it is enforced.** One middleware looks up the route in `server/routePolicy.ts` and checks the caller's role before any handler runs (a route missing from that table fails the test suite). Handlers then scope by case: workers see `assigned_to = me`; supervisors see their agency; partner intake sees cases with a handoff addressed to their agency; org admins see a case only during an unexpired break-glass grant. A case outside scope answers 404, never 403, so its existence is not revealed. Since PR 3, partner intake's scope also includes cases with a sent state-machine handoff addressed to its agency (drafts grant nothing), and each handoff route checks the handoff itself: see `docs/handoffs.md`.

**Peers** never reach clinical forms: PHQ-9 entry needs a clinical specialist (server-side 403 `clinical_forms_restricted`), and clinical intake packets, files and documents (`sud`, `behavioral_health`, `medical`, `residential` teams) are refused to anyone but a clinical specialist on that team. Other roles see restricted clinical document bodies redacted.

**Existing accounts** keep working: the migration backfills memberships (`admin` → org admin, peer support → peer, intake/care coordinator → navigator, other specialists → clinical, research-only → researcher), and any account still without a membership gets the same mapping at sign-in. The older `app_users.role` / `specialist_role` fields are kept in step automatically when a membership changes.

## Sign-in

- **Invite-only staff accounts.** Org admins create an invite (email, role, agency, team). The link is single-use, valid 72 hours, and stored only as a SHA-256 hash. No mail provider is configured yet, so the admin screen shows the link once to send directly. Admins never type passwords: the old create-user and set-password routes are gone; admins issue a 30-minute reset link instead, and can reset a lost authenticator.
- **MFA is required for every staff account** (TOTP plus 10 single-use recovery codes). A staff session that has not passed MFA can only enroll; every other non-public route answers 403 `mfa_required`. Staff who existed before this change enroll at their next sign-in.
- **Sessions:** staff 12 h absolute, 30 min idle; clients unchanged (7 days).
- **Lockout:** 5 failed sign-ins (password or code) lock the account for 15 minutes (423).
- **Break-glass:** `POST /api/staff/break-glass { caseId, reason }` (org admin only). Reason of 10+ characters with no identifiers; lasts 1 hour; written to the admin audit log; every supervisor in the case's agency gets a notice.

## Environment

| Variable | Needed | Purpose |
|---|---|---|
| `MFA_ENCRYPTION_KEY` | **Yes**, for staff sign-in | 32+ random characters. Encrypts TOTP secrets. Without it MFA returns 503 and staff stay locked out of staff routes. Changing it forces every staff member to re-enroll. |
| `ADMIN_BOOTSTRAP_TOKEN` | Only for the very first admin | 32+ characters. Unlocks `POST /api/setup/admin` while no admin exists. Remove it afterwards. |
| `PUBLIC_APP_URL` | Optional | Base URL for invite and reset links (defaults to the request host). |

## First admin

On a database that already has an administrator, nothing to do: that admin becomes an org admin and sets up two-step sign-in at next sign-in.

On a fresh database:
1. Set `MFA_ENCRYPTION_KEY` and `ADMIN_BOOTSTRAP_TOKEN` in the deployment environment and redeploy.
2. Open the Admin portal. It shows first-admin setup; enter the setup token, your name, email and your own password.
3. Scan the QR code with an authenticator app, enter the code, and save the 10 recovery codes.
4. Remove `ADMIN_BOOTSTRAP_TOKEN` from the environment. Invite everyone else from **Team**.

No password is ever stored in code, environment variables, or logs.

## Held for the owner (not built here)

- Whether the care-coordination module stores PHI: unchanged; it keeps its current behavior.
- Agency-configurable timers and caseload caps: `staff_memberships.caseload_cap` exists but nothing reads it yet.
