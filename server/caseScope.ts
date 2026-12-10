import { capabilityScope, type Capability, type StaffRole, type StaffTeam } from "../shared/permissions";

/** Every case and staff account that predates agencies lives here (migration 20261209). */
export const DEFAULT_AGENCY_ID = "00000000-0000-4000-8000-000000000001";

export type StaffContext = {
  userId: string;
  role: StaffRole;
  agencyId: string;
  team: StaffTeam | null;
  membershipId: string | null;
};

/**
 * SQL that limits `referral_cases` (aliased `alias`) to what a staff member may
 * reach with `capability`: their own caseload, their agency's team (supervisor),
 * handoffs addressed to their agency (partner intake; care-team handoffs and sent
 * state-machine handoffs, never drafts), or cases opened by an
 * unexpired break-glass grant (org admin). Anything else matches nothing.
 */
export function caseScopeClause(staff: StaffContext | null, capability: Capability, alias = "c", nowMs = Date.now()): { sql: string; params: Array<string | number> } {
  const scope = staff ? capabilityScope(staff.role, capability) : null;
  if (!staff || !scope) return { sql: "1 = 0", params: [] };
  switch (scope) {
    case "own":
      return { sql: `${alias}.assigned_to = ?`, params: [staff.userId] };
    case "team":
      return { sql: `${alias}.agency_id = ?`, params: [staff.agencyId] };
    case "agency_handoffs":
      // Care-team handoffs (PR 2) and state-machine handoffs (PR 3) addressed to their agency. A draft has not been sent, so it grants nothing.
      return {
        sql: `(EXISTS (SELECT 1 FROM care_team_handoffs scope_h WHERE scope_h.case_id = ${alias}.id AND scope_h.to_agency_id = ?) OR EXISTS (SELECT 1 FROM handoffs scope_nh WHERE scope_nh.case_id = ${alias}.id AND scope_nh.to_agency_id = ? AND scope_nh.state <> 'draft'))`,
        params: [staff.agencyId, staff.agencyId],
      };
    case "break_glass":
      return { sql: `EXISTS (SELECT 1 FROM break_glass_grants scope_bg WHERE scope_bg.case_id = ${alias}.id AND scope_bg.user_id = ? AND scope_bg.revoked_at IS NULL AND scope_bg.expires_at > ?)`, params: [staff.userId, nowMs] };
    default:
      return { sql: "1 = 0", params: [] };
  }
}

/** Roles that can hold a caseload (targets for assignment). */
export const CASELOAD_ROLES: readonly StaffRole[] = ["peer", "navigator", "outreach", "clinical", "supervisor"];

/**
 * Whether a staff member may act on a handoff addressed to `toAgencyId` / `toTeam`:
 * partner intake, navigators and supervisors for their own agency; clinical
 * specialists for their own team within their agency.
 */
export function canRespondToHandoff(staff: StaffContext | null, handoff: { toAgencyId: string | null; toTeam: string | null }) {
  const scope = staff ? capabilityScope(staff.role, "handoff.respond") : null;
  if (!staff || !scope) return false;
  const sameAgency = (handoff.toAgencyId || DEFAULT_AGENCY_ID) === staff.agencyId;
  if (scope === "own_team") return sameAgency && Boolean(staff.team) && handoff.toTeam === staff.team;
  return sameAgency;
}
