import { describe, expect, it } from "vitest";
import { can, STAFF_ROLES, type StaffRole } from "../../../shared/permissions";
import { navGroups, notificationTarget, routeFromSearch, routeToSearch, STAFF_STAGES, staffNavGroups, type NavContext, type NotificationInput } from "./routes";

const client: NavContext = { account: { role: "client" } };
const admin: NavContext = { account: { role: "admin" }, staffRole: "org_admin" };
const staff = (role: StaffRole): NavContext => ({ account: { role: role === "org_admin" ? "admin" : "researcher" }, staffRole: role });
const note = (input: Partial<NotificationInput> & { id: string }): NotificationInput => ({ title: "", message: "", createdAt: 0, ...input });

describe("notification → screen mapping", () => {
  it("uses the server's link and lands on the exact record", () => {
    const target = notificationTarget(note({ id: "care-document-d1", link: { kind: "care-document", caseNumber: "ZS-1042", documentId: "d1" } }), admin);
    expect(target).toMatchObject({ category: "documents", action: "sign", route: { screen: "care-coordination", params: { caseNumber: "ZS-1042", documentId: "d1", focus: "documents" } } });
    expect(target.approximate).toBeFalsy();
  });

  it.each([
    [{ kind: "care-handoff", caseNumber: "ZS-1", handoffId: "h1" }, "care-coordination", "handoffs", "review"],
    [{ kind: "care-file", caseNumber: "ZS-1", fileId: "f1" }, "care-coordination", "files", "sign"],
    [{ kind: "care-file", caseNumber: "ZS-1", fileId: "f1", signed: true }, "care-coordination", "files", "view"],
    [{ kind: "care-milestone", caseNumber: "ZS-1" }, "care-coordination", "milestones", "review"],
    [{ kind: "care-task", caseNumber: "ZS-1" }, "care-coordination", "tasks", "review"],
    [{ kind: "follow-up", caseId: "c1", caseNumber: "ZS-1" }, "admin-dashboard", "outcome", "record-outcome"],
  ] as const)("%o → %s (%s)", (link, screen, focus, action) => {
    const target = notificationTarget(note({ id: "x", link }), admin);
    expect(target.route.screen).toBe(screen);
    expect(target.route.params?.focus).toBe(focus);
    expect(target.action).toBe(action);
  });

  it("sends a client's referral update to their referral timeline, and staff to the status check (nearest screen)", () => {
    const link = { kind: "referral", caseId: "c1", caseNumber: "ZS-1" } as const;
    expect(notificationTarget(note({ id: "e1", link }), client).route).toEqual({ screen: "referral-history", params: { caseId: "c1", caseNumber: "ZS-1", focus: "timeline" } });
    const forStaff = notificationTarget(note({ id: "e1", link }), admin);
    expect(forStaff.route.screen).toBe("referral-status");
    expect(forStaff.approximate).toBe(true);
  });

  it("marks the links with no exact screen yet as approximate", () => {
    expect(notificationTarget(note({ id: "x", link: { kind: "care-plan", caseNumber: "ZS-1" } }), client).approximate).toBe(true);
    expect(notificationTarget(note({ id: "x", link: { kind: "staff-notice" } }), admin).approximate).toBe(true);
    expect(notificationTarget(note({ id: "x", link: { kind: "privacy" } }), client).route).toEqual({ screen: "privacy" });
  });

  it("still works for older payloads without a link (derived from the id)", () => {
    expect(notificationTarget(note({ id: "care-handoff-h9", message: "ZS-1042 · Review before accepting" }), admin).route.params).toMatchObject({ caseNumber: "ZS-1042", handoffId: "h9" });
    expect(notificationTarget(note({ id: "research-retention-p1" }), admin).route.params).toMatchObject({ section: "research", participantId: "p1", focus: "participant" });
  });

  it("round-trips deep links through the URL", () => {
    const route = { screen: "care-coordination", params: { caseNumber: "ZS-1042", documentId: "d1", focus: "documents" } } as const;
    expect(routeFromSearch(routeToSearch(route))).toEqual(route);
    expect(routeFromSearch("?screen=staff-home")).toEqual({ screen: "staff-home", params: undefined });
    expect(routeFromSearch("?screen=not-a-screen")).toBeNull();
  });
});

describe("role-filtered menu", () => {
  it("shows no staff groups to a client or a signed-out visitor", () => {
    for (const ctx of [client, { account: null }] as NavContext[]) {
      expect(navGroups(ctx).map((group) => group.id)).toEqual(["find", "account", "app"]);
      expect(staffNavGroups(ctx)).toEqual([]);
    }
  });

  it("groups staff entries by stage, in journey order, after the staff home", () => {
    const ids = staffNavGroups(admin).map((group) => group.id);
    expect(ids[0]).toBe("staff");
    expect(ids[ids.length - 1]).toBe("staff-tools");
    const stages = ids.filter((id) => (STAFF_STAGES as readonly string[]).includes(id));
    expect(stages).toEqual([...STAFF_STAGES].filter((stage) => stages.includes(stage)));
    expect(navGroups(admin).map((group) => group.id)).toEqual(["find", "account", ...ids, "app"]);
  });

  it("offers each entry only to roles holding its capability", () => {
    for (const role of STAFF_ROLES) {
      const items = staffNavGroups(staff(role)).flatMap((group) => group.items.map((entry) => entry.id));
      expect(items).toContain("staff-home");
      expect(items.includes("intake")).toBe(can(role, "case.update") && can(role, "handoff.create"));
      expect(items.includes("handoffs")).toBe(can(role, "handoff.respond") || can(role, "handoff.create"));
      expect(items.includes("team")).toBe(can(role, "admin.manage"));
      expect(items.includes("record-outcome")).toBe(can(role, "outcome.record"));
      expect(items.includes("reports")).toBe(can(role, "reports.aggregate"));
    }
  });

  it("keeps a research-only account out of identified care stages", () => {
    const ids = staffNavGroups(staff("researcher")).map((group) => group.id);
    expect(ids).not.toContain("intake");
    expect(ids).not.toContain("screening");
    expect(ids).not.toContain("referral");
  });

  it("uses verb-first labels for every staff action", () => {
    const labels = staffNavGroups(admin).flatMap((group) => group.items).filter((entry) => !["staff-home", "portal"].includes(entry.id)).map((entry) => entry.label.en);
    for (const label of labels) expect(label, label).toMatch(/^(Start|Open|Collect|Write|Review|Send|Work|Check|Record|Run|Manage|Keep)\b/);
  });
});
