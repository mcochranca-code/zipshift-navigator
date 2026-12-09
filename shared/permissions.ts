/**
 * Staff roles and capabilities: the single least-privilege matrix shared by the
 * API (route policy and `requireCapability`) and the client UI (which only uses
 * it to hide controls the account could not use anyway).
 *
 * Source: the staff workflow spec, section 1. Clients keep `app_users.role =
 * "client"` and are not covered here. Staff hold one `staff_memberships` row
 * per agency with one of the ten roles below; teams (SUD, BH, medical,
 * residential, intake, peer, coordination) are an attribute of the membership
 * and no longer double as roles.
 *
 * A cell is a scope string, not just yes/no, so handlers can narrow what the
 * capability reaches (own caseload, team, own agency, break-glass, ...).
 * A missing cell means the role does not have the capability at all.
 */

export const STAFF_ROLES = [
  "peer",
  "navigator",
  "outreach",
  "clinical",
  "supervisor",
  "partner_intake",
  "steward",
  "researcher",
  "research_coder",
  "org_admin",
] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  peer: "Peer support",
  navigator: "Navigator / case worker",
  outreach: "Outreach / field",
  clinical: "Clinical specialist",
  supervisor: "Supervisor",
  partner_intake: "Partner intake",
  steward: "Directory steward",
  researcher: "Researcher",
  research_coder: "Research coder",
  org_admin: "Org admin",
};

/** Team values match the legacy specialist roles, so existing care-portal data keeps working. */
export const STAFF_TEAMS = [
  "intake_specialist",
  "care_coordinator",
  "peer_support_specialist",
  "sud_specialist",
  "behavioral_health_specialist",
  "medical_specialist",
  "residential_care_specialist",
] as const;
export type StaffTeam = (typeof STAFF_TEAMS)[number];

/** Teams whose work is clinical documentation (ASAM, PHQ-9, TB, 42 CFR Part 2, medical releases). */
export const CLINICAL_TEAMS: readonly StaffTeam[] = ["sud_specialist", "behavioral_health_specialist", "medical_specialist", "residential_care_specialist"];

export const CAPABILITIES = [
  "case.view", // see a case with identifiers
  "case.update", // status, priority, notes, care-portal tasks/milestones/documents on a visible case
  "contact.quick_log", // quick-log a contact
  "encounter.note", // structured encounter note (YellowBook until PR 4)
  "clinical.forms", // ASAM, PHQ-9, TB, 42 CFR Part 2 and other clinical packets
  "handoff.create",
  "handoff.respond", // acknowledge / accept / decline
  "outcome.record",
  "caseload.manage", // reassign, set caps
  "team.view", // team load view
  "directory.edit", // directory edits / verification
  "reports.aggregate", // aggregate reports (n >= 11)
  "research.study", // pseudonymous study records for studies the account belongs to
  "research.export", // pseudonymous study export
  "research.enroll", // link a visible, consented case to a study (ZipShift addition; see docs)
  "coding.blind", // blind double-coding
  "case.export", // identified case CSV: one agency, second approver required
  "admin.manage", // users, agencies, invites, settings
] as const;
export type Capability = (typeof CAPABILITIES)[number];

export type Scope =
  | "own" // own caseload / own assignments
  | "lite" // reduced form (peer and outreach notes)
  | "full"
  | "own_team" // clinical specialist: only their own team's clinical work
  | "own_agency"
  | "team" // supervisor: their agency's team
  | "agency_handoffs" // partner intake: handoffs addressed to their agency only
  | "break_glass" // org admin: one case, typed reason, 1 hour, audited, supervisor notified
  | "suggest" // can suggest a directory change, not apply it
  | "all"
  | "study_member_second_approver"
  | "approver"
  | "assigned_units";

const CASEWORK: Partial<Record<Capability, Scope>> = {
  "case.view": "own",
  "case.update": "own",
  "contact.quick_log": "own",
  "handoff.create": "own",
  "outcome.record": "own",
  "directory.edit": "suggest",
};

export const PERMISSION_MATRIX: Record<StaffRole, Partial<Record<Capability, Scope>>> = {
  peer: { ...CASEWORK, "encounter.note": "lite" },
  navigator: { ...CASEWORK, "encounter.note": "full", "handoff.respond": "own_agency", "research.enroll": "own" },
  outreach: { ...CASEWORK, "encounter.note": "lite" },
  clinical: { ...CASEWORK, "encounter.note": "full", "clinical.forms": "own_team", "handoff.respond": "own_team", "research.enroll": "own" },
  supervisor: {
    "case.view": "team",
    "case.update": "team",
    "handoff.create": "team",
    "handoff.respond": "team",
    "outcome.record": "team",
    "caseload.manage": "team",
    "team.view": "team",
    "directory.edit": "suggest",
    "reports.aggregate": "team",
    "research.enroll": "team",
    "case.export": "team",
  },
  partner_intake: {
    "case.view": "agency_handoffs",
    "handoff.respond": "agency_handoffs",
    "outcome.record": "agency_handoffs",
    "directory.edit": "own_agency",
  },
  steward: { "directory.edit": "all" },
  researcher: { "reports.aggregate": "all", "research.study": "study_member_second_approver", "research.export": "study_member_second_approver" },
  research_coder: { "coding.blind": "assigned_units" },
  org_admin: {
    "case.view": "break_glass",
    "caseload.manage": "all",
    "team.view": "all",
    "reports.aggregate": "all",
    "research.study": "approver",
    "research.export": "approver",
    "case.export": "all", // one agency per export, only after a second administrator approves (PR 1)
    "admin.manage": "all",
  },
};

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === "string" && (STAFF_ROLES as readonly string[]).includes(value);
}

export function isStaffTeam(value: unknown): value is StaffTeam {
  return typeof value === "string" && (STAFF_TEAMS as readonly string[]).includes(value);
}

/** The scope a role holds for a capability, or null when it does not hold it. */
export function capabilityScope(role: StaffRole | null | undefined, capability: Capability): Scope | null {
  if (!role) return null;
  return PERMISSION_MATRIX[role]?.[capability] ?? null;
}

export function can(role: StaffRole | null | undefined, capability: Capability): boolean {
  return capabilityScope(role, capability) !== null;
}

/** True when a clinical specialist on `team` may work a clinical item that belongs to `itemTeam`. */
export function canUseClinicalForm(member: { role: StaffRole | null | undefined; team?: string | null }, itemTeam?: string | null) {
  if (capabilityScope(member.role, "clinical.forms") !== "own_team") return false;
  if (!member.team || !CLINICAL_TEAMS.includes(member.team as StaffTeam)) return false;
  return !itemTeam || itemTeam === member.team;
}

/** A packet, document, or instrument owned by a clinical team counts as a clinical form. */
export function isClinicalTeam(team: unknown) {
  return typeof team === "string" && CLINICAL_TEAMS.includes(team as StaffTeam);
}

/**
 * Safe default mapping for accounts that predate memberships (spec backfill):
 * admin -> org_admin; peer_support_specialist -> peer; intake_specialist /
 * care_coordinator -> navigator; any other specialist -> clinical;
 * research-only -> researcher. Clients have no staff role.
 */
export function legacyStaffRole(user: { role: string; specialistRole?: string | null } | null | undefined): StaffRole | null {
  if (!user) return null;
  if (user.role === "admin") return "org_admin";
  if (user.role !== "researcher") return null;
  const specialist = user.specialistRole || null;
  if (!specialist) return "researcher";
  if (specialist === "peer_support_specialist") return "peer";
  if (specialist === "intake_specialist" || specialist === "care_coordinator") return "navigator";
  return "clinical";
}

/**
 * The legacy account fields an invited staff member is created with, so the
 * older tier checks (shared/accessPolicy.ts, the researcher route allowlist)
 * keep agreeing with the new role: org_admin is `admin`; researcher,
 * research_coder and steward are research-only `researcher` accounts; the
 * caseworking roles are care-team `researcher` accounts with a team.
 */
export function legacyAccountFor(role: StaffRole, team: StaffTeam | null): { role: "admin" | "researcher"; specialistRole: StaffTeam | null } {
  if (role === "org_admin") return { role: "admin", specialistRole: null };
  if (role === "researcher" || role === "research_coder" || role === "steward") return { role: "researcher", specialistRole: null };
  if (role === "peer") return { role: "researcher", specialistRole: "peer_support_specialist" };
  if (role === "partner_intake") return { role: "researcher", specialistRole: "intake_specialist" };
  return { role: "researcher", specialistRole: team || "care_coordinator" };
}

/** Which team values a role may carry; clinical specialists must name a clinical team. */
export function validateRoleTeam(role: StaffRole, team: unknown): { ok: true; team: StaffTeam | null } | { ok: false; error: string } {
  if (team === undefined || team === null || team === "") {
    if (role === "clinical") return { ok: false, error: "A clinical specialist needs a clinical team (SUD, behavioral health, medical, or residential)." };
    return { ok: true, team: role === "peer" ? "peer_support_specialist" : null };
  }
  if (!isStaffTeam(team)) return { ok: false, error: "Unsupported team." };
  if (role === "clinical" && !isClinicalTeam(team)) return { ok: false, error: "A clinical specialist needs a clinical team (SUD, behavioral health, medical, or residential)." };
  if (role === "peer" && team !== "peer_support_specialist") return { ok: false, error: "Peers belong to the peer support team." };
  if (["researcher", "research_coder", "steward", "org_admin", "partner_intake"].includes(role)) return { ok: true, team: null };
  if (role !== "clinical" && role !== "supervisor" && isClinicalTeam(team)) return { ok: false, error: "Only clinical specialists and supervisors can belong to a clinical team." };
  return { ok: true, team };
}

/** Staff sessions: 12 h absolute, 30 min idle (spec section 7). Clients are unchanged. */
export const STAFF_SESSION_ABSOLUTE_MS = 12 * 60 * 60 * 1000;
export const STAFF_SESSION_IDLE_MS = 30 * 60 * 1000;
/** Lockout after 5 failed logins, for 15 minutes. */
export const LOGIN_LOCKOUT_THRESHOLD = 5;
export const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;
/** Invites are single-use and valid for 72 hours. */
export const INVITE_TTL_MS = 72 * 60 * 60 * 1000;
/** Break-glass grants last one hour. */
export const BREAK_GLASS_TTL_MS = 60 * 60 * 1000;
