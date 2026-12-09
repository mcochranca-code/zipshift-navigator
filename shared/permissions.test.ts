import { describe, expect, it } from "vitest";
import { CAPABILITIES, PERMISSION_MATRIX, STAFF_ROLES, can, canUseClinicalForm, capabilityScope, legacyAccountFor, legacyStaffRole, validateRoleTeam, type Capability, type StaffRole } from "./permissions";

/**
 * The staff workflow spec's section 1 table, transcribed cell by cell
 * ("–" = no access). Changing a cell here or in shared/permissions.ts is a
 * least-privilege decision; this test fails until both agree.
 */
const ROLES: StaffRole[] = ["peer", "navigator", "outreach", "clinical", "supervisor", "partner_intake", "steward", "researcher", "research_coder", "org_admin"];
const SPEC_TABLE: Array<[Capability, Array<string | null>]> = [
  ["case.view", ["own", "own", "own", "own", "team", "agency_handoffs", null, null, null, "break_glass"]],
  ["contact.quick_log", ["own", "own", "own", "own", null, null, null, null, null, null]],
  ["encounter.note", ["lite", "full", "lite", "full", null, null, null, null, null, null]],
  ["clinical.forms", [null, null, null, "own_team", null, null, null, null, null, null]],
  ["handoff.create", ["own", "own", "own", "own", "team", null, null, null, null, null]],
  ["handoff.respond", [null, "own_agency", null, "own_team", "team", "agency_handoffs", null, null, null, null]],
  ["outcome.record", ["own", "own", "own", "own", "team", "agency_handoffs", null, null, null, null]],
  ["caseload.manage", [null, null, null, null, "team", null, null, null, null, "all"]],
  ["team.view", [null, null, null, null, "team", null, null, null, null, "all"]],
  ["directory.edit", ["suggest", "suggest", "suggest", "suggest", "suggest", "own_agency", "all", null, null, null]],
  ["reports.aggregate", [null, null, null, null, "team", null, null, "all", null, "all"]],
  ["research.export", [null, null, null, null, null, null, null, "study_member_second_approver", null, "approver"]],
  ["coding.blind", [null, null, null, null, null, null, null, null, "assigned_units", null]],
  ["admin.manage", [null, null, null, null, null, null, null, null, null, "all"]],
];

describe("permission matrix", () => {
  it("has exactly the ten spec roles", () => {
    expect([...STAFF_ROLES]).toEqual(ROLES);
  });

  it("matches the spec table cell by cell", () => {
    for (const [capability, cells] of SPEC_TABLE) {
      ROLES.forEach((role, index) => expect(capabilityScope(role, capability), `${role} × ${capability}`).toBe(cells[index]));
    }
  });

  it("grants nothing outside the declared capabilities", () => {
    for (const role of ROLES) for (const key of Object.keys(PERMISSION_MATRIX[role])) expect(CAPABILITIES).toContain(key);
  });

  it("keeps peers off clinical forms entirely", () => {
    expect(can("peer", "clinical.forms")).toBe(false);
    expect(canUseClinicalForm({ role: "peer", team: "peer_support_specialist" })).toBe(false);
    expect(canUseClinicalForm({ role: "peer", team: "sud_specialist" }, "sud_specialist")).toBe(false);
  });

  it("limits clinical specialists to their own clinical team", () => {
    expect(canUseClinicalForm({ role: "clinical", team: "sud_specialist" }, "sud_specialist")).toBe(true);
    expect(canUseClinicalForm({ role: "clinical", team: "sud_specialist" }, "medical_specialist")).toBe(false);
    expect(canUseClinicalForm({ role: "clinical", team: "behavioral_health_specialist" })).toBe(true);
    expect(canUseClinicalForm({ role: "supervisor", team: "sud_specialist" }, "sud_specialist")).toBe(false);
    expect(canUseClinicalForm({ role: "org_admin", team: null })).toBe(false);
  });

  it("gives org admins identified case access only through break-glass", () => {
    expect(capabilityScope("org_admin", "case.view")).toBe("break_glass");
    expect(can("org_admin", "case.update")).toBe(false);
    expect(can("org_admin", "clinical.forms")).toBe(false);
  });
});

describe("safe default role mapping for existing accounts", () => {
  it("backfills as the spec says", () => {
    expect(legacyStaffRole({ role: "researcher", specialistRole: "peer_support_specialist" })).toBe("peer");
    expect(legacyStaffRole({ role: "researcher", specialistRole: "intake_specialist" })).toBe("navigator");
    expect(legacyStaffRole({ role: "researcher", specialistRole: "care_coordinator" })).toBe("navigator");
    for (const team of ["sud_specialist", "behavioral_health_specialist", "medical_specialist", "residential_care_specialist"]) expect(legacyStaffRole({ role: "researcher", specialistRole: team })).toBe("clinical");
    expect(legacyStaffRole({ role: "researcher", specialistRole: null })).toBe("researcher");
    expect(legacyStaffRole({ role: "admin" })).toBe("org_admin");
    expect(legacyStaffRole({ role: "client" })).toBeNull();
    expect(legacyStaffRole(null)).toBeNull();
  });

  it("creates invited accounts whose legacy tier agrees with the new role", () => {
    expect(legacyAccountFor("org_admin", null)).toEqual({ role: "admin", specialistRole: null });
    expect(legacyAccountFor("researcher", null)).toEqual({ role: "researcher", specialistRole: null });
    expect(legacyAccountFor("steward", null)).toEqual({ role: "researcher", specialistRole: null });
    expect(legacyAccountFor("peer", null)).toEqual({ role: "researcher", specialistRole: "peer_support_specialist" });
    expect(legacyAccountFor("clinical", "sud_specialist")).toEqual({ role: "researcher", specialistRole: "sud_specialist" });
    for (const role of ROLES) expect(legacyStaffRole(legacyAccountFor(role, role === "clinical" ? "sud_specialist" : null)), role).not.toBeNull();
  });

  it("validates teams per role", () => {
    expect(validateRoleTeam("clinical", null).ok).toBe(false);
    expect(validateRoleTeam("clinical", "care_coordinator").ok).toBe(false);
    expect(validateRoleTeam("clinical", "sud_specialist")).toEqual({ ok: true, team: "sud_specialist" });
    expect(validateRoleTeam("peer", undefined)).toEqual({ ok: true, team: "peer_support_specialist" });
    expect(validateRoleTeam("peer", "sud_specialist").ok).toBe(false);
    expect(validateRoleTeam("navigator", "sud_specialist").ok).toBe(false);
    expect(validateRoleTeam("researcher", "sud_specialist")).toEqual({ ok: true, team: null });
    expect(validateRoleTeam("navigator", "nonsense").ok).toBe(false);
  });
});
