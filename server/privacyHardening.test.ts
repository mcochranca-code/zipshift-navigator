import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { RETIRED_FIELD_PATTERN } from "../shared/retiredFields";

/**
 * Staff workflow PR 1 (privacy hardening) acceptance tests over HTTP, with an
 * in-memory stand-in for MySQL (the same harness as researcherLockdown.test.ts).
 */
const CLIENT_NAME = "Jane Q Client";

const state = vi.hoisted(() => ({
  executed: [] as Array<{ sql: string; params: unknown[] }>,
  approvals: {} as Record<string, Record<string, unknown>>,
  loginHash: "",
}));

function fakeRows(sql: string, params: unknown[] = []): unknown[] {
  const text = sql.replace(/\s+/g, " ");
  if (text.includes("FROM referral_cases GROUP BY status")) return [{ status: "new", count: 4 }, { status: "in_progress", count: 30 }, { status: "completed", count: 20 }];
  if (text.includes("FROM directory_resources") && text.includes("COUNT(*) AS total")) return [{ total: 30, verified: 2 }];
  if (text.includes("FROM case_events GROUP BY event_type")) return [{ event_type: "CONTACT_WEBFORM_SUBMIT", count: 54 }, { event_type: "ACCESS_OUTCOME_RECORDED", count: 3 }];
  if (text.includes("FROM field_test_events WHERE created_at >= ? GROUP BY event_type")) return [{ event_type: "guided_start", event_count: 5, participant_count: 3 }];
  if (text.includes("SELECT event_type, created_at FROM field_test_events")) return Array.from({ length: 5 }, () => ({ event_type: "guided_start", created_at: Date.now() - 86400000 }));
  if (text.includes("FROM zip_search_aggregates")) return [{ zip_code: "95354", count: 3 }, { zip_code: "95350", count: 40 }];
  if (text.includes("FROM referral_cases WHERE created_at >= ?")) return Array.from({ length: 3 }, (_, index) => ({ case_id: `case-${index}`, created_at: Date.now() - 10 * 86400000, housing_status: "unsheltered", sdoh_consent: 1 }));
  if (text.includes("FROM referral_access_outcomes o JOIN referral_cases c")) return Array.from({ length: 3 }, (_, index) => ({ case_id: `case-${index}`, outcome: "connected", barriers_json: "[]", housing_status_snapshot: "unsheltered", connected_at: Date.now() - 5 * 86400000, created_at: Date.now() - 5 * 86400000 }));
  if (text.startsWith("SELECT id, agency_id, role, team FROM staff_memberships WHERE user_id = ?") && params[0] === "user-supervisor-token") return [{ id: "m-supervisor", agency_id: "agency-1", role: "supervisor", team: "care_coordinator" }];
  if (text.includes("FROM export_approvals WHERE id = ?")) { const row = state.approvals[String(params[0])]; return row ? [row] : []; }
  if (text.includes("FROM export_approvals WHERE requested_by = ?")) return Object.values(state.approvals);
  if (text.includes("FROM studies s JOIN study_memberships m") || text.startsWith("SELECT id FROM studies WHERE id = ?")) return [{ id: "study-1" }];
  if (text.includes("SELECT c.case_number, c.service_category, c.status, c.priority, c.created_at, c.updated_at")) return [{ case_number: "CASE-2026-ABC123", client_name: CLIENT_NAME, service_category: "Food", status: "new", priority: "standard", created_at: 1, updated_at: 1, assigned_name: "Staff Person" }];
  if (text.includes("FROM research_participant_controls p LEFT JOIN research_assessments a")) return [{ pseudonym: "STUDY-1A2B3C4D", enrollment_status: "enrolled", retention_until: null, instrument_key: "phq9", instrument_version: "2.0", score: 7, status: "complete", created_at: 1 }];
  return [];
}

vi.mock("mysql2/promise", () => {
  const pool = {
    query: async (sql: string, params: unknown[] = []) => [fakeRows(sql, params), []],
    execute: async (sql: string, params: unknown[] = []) => { state.executed.push({ sql, params }); return [{ affectedRows: 1 }, []]; },
    getConnection: async () => ({ ...pool, beginTransaction: async () => undefined, commit: async () => undefined, rollback: async () => undefined, release: () => undefined }),
    end: async () => undefined,
  };
  const createPool = () => pool;
  return { createPool, default: { createPool } };
});

vi.mock("./db/repositories", () => {
  const sessions: Record<string, { role: string; specialist_role: string | null }> = {
    "researcher-token": { role: "researcher", specialist_role: null },
    "care-token": { role: "researcher", specialist_role: "care_coordinator" },
    "admin-token": { role: "admin", specialist_role: null },
    "admin2-token": { role: "admin", specialist_role: null },
    // PR 2: identified case exports belong to supervisors (own agency) and org admins.
    "supervisor-token": { role: "researcher", specialist_role: "care_coordinator" },
    "client-token": { role: "client", specialist_role: null },
  };
  return {
    authRepository: {
      getSession: async (id: string) => {
        if (sessions[id]) return { id, expires_at: Date.now() + 60000, created_at: Date.now(), last_seen_at: Date.now(), mfa_verified_at: Date.now(), user_id: `user-${id}`, email: `${id}@example.test`, display_name: `Staff ${id}`, ...sessions[id] };
        // A session the login route just created (64 hex characters).
        if (/^[0-9a-f]{64}$/.test(id)) return { id, expires_at: Date.now() + 60000, user_id: "user-login", email: "login@example.test", display_name: "Login Staff", role: "admin", specialist_role: null };
        return null;
      },
      getActiveUserByEmail: async (email: string) => email === "login@example.test" ? { id: "user-login", email, display_name: "Login Staff", role: "admin", specialist_role: null, password_hash: state.loginHash } : null,
    },
    clientProfileRepository: { getByUserId: async () => null },
    directoryRepository: { search: async () => [] },
  };
});

const approval = (id: string, overrides: Record<string, unknown> = {}) => {
  state.approvals[id] = { id, export_type: "case-report-csv", scope_type: "agency", scope_id: "agency-1", status: "approved", requested_by: "user-supervisor-token", requested_at: Date.now() - 1000, decided_by: "user-admin-token", decided_at: Date.now() - 500, used_at: null, reason: "Quarterly reconciliation", ...overrides };
};

describe("privacy hardening over HTTP (staff workflow PR 1)", () => {
  let server: Server;
  let baseUrl = "";
  const call = (token: string | null, route: string, init: RequestInit = {}) => fetch(`${baseUrl}${route}`, { ...init, headers: { "content-type": "application/json", ...(token ? { "x-session-id": token } : {}), ...(init.headers || {}) } });
  const audits = (action?: string) => state.executed.filter(({ sql, params }) => sql.startsWith("INSERT INTO access_audit") && (!action || params[4] === action));
  const savedEnv = { DATABASE_URL: process.env.DATABASE_URL, RESEARCH_PSEUDONYM_SECRET: process.env.RESEARCH_PSEUDONYM_SECRET, DB_AUTO_MIGRATE: process.env.DB_AUTO_MIGRATE, STUDY_BUILD_ID: process.env.STUDY_BUILD_ID };

  beforeAll(async () => {
    process.env.DATABASE_URL = "mysql://test@127.0.0.1:3306/zipshift_test";
    process.env.RESEARCH_PSEUDONYM_SECRET = "test-research-pseudonym-secret-0123456789";
    process.env.DB_AUTO_MIGRATE = "0";
    process.env.STUDY_BUILD_ID = "test-build-001";
    const { hashPassword } = await import("./authUtils");
    state.loginHash = hashPassword("CorrectHorse123!");
    const { createZipShiftApp } = await import("./index");
    server = createServer(await createZipShiftApp());
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not bind.");
    baseUrl = `http://127.0.0.1:${address.port}`;
    await fetch(`${baseUrl}/api/setup/status`);
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const [name, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  beforeEach(() => { state.executed.length = 0; state.approvals = {}; });

  describe("every report route suppresses cells of 1–10", () => {
    it("summary: small status and event cells are hidden, with complementary suppression, and there is no average score", async () => {
      const response = await call("researcher-token", "/api/staff/reports/summary");
      expect(response.status).toBe(200);
      const text = await response.text();
      expect(text).not.toMatch(/average/i);
      expect(text).not.toMatch(RETIRED_FIELD_PATTERN);
      const body = JSON.parse(text);
      expect(body.minimumCellSize).toBe(11);
      expect(body.byStatus).toEqual({ new: null, in_progress: 30, completed: null });
      expect(body.summary).toMatchObject({ totalCases: 54, openCases: null, completedCases: null, completionRate: null });
      expect(body.events).toContainEqual({ eventType: "ACCESS_OUTCOME_RECORDED", count: null, suppressed: true });
    });

    it("field-test: small counts, participants and days are hidden", async () => {
      const body = await (await call("researcher-token", "/api/staff/reports/field-test")).json();
      expect(body.events).toEqual([{ eventType: "guided_start", count: null, participants: null, suppressed: true }]);
      expect(body.history.every((point: { guidedStart: number | null }) => point.guidedStart === null || point.guidedStart === 0)).toBe(true);
      expect(body.history.some((point: { guidedStart: number | null }) => point.guidedStart === null)).toBe(true);
    });

    it("zip-demand: counts below 11 are hidden (was 3)", async () => {
      const body = await (await call("researcher-token", "/api/staff/reports/zip-demand")).json();
      expect(body.minimumCohort).toBe(11);
      expect(body.demand).toContainEqual({ zipCode: "95354", searchCount: null, suppressed: true });
      expect(body.demand).toContainEqual({ zipCode: "95350", searchCount: 40, suppressed: false });
    });

    it("access outcomes view and aggregate CSV: 3 referrals are suppressed", async () => {
      const body = await (await call("researcher-token", "/api/research/access-outcomes?periodDays=90")).json();
      expect(body.report.totals.referrals).toEqual({ value: null, suppressed: true });
      const csv = await (await call("researcher-token", "/api/research/access-outcomes.csv?periodDays=90")).text();
      expect(csv).toContain('"outcomes","unsheltered","referrals","<11"');
      expect(csv).not.toContain('"3"');
    });
  });

  describe("second-approver exports", () => {
    it("refuses the identified case CSV without an approval (403) and reads no cases", async () => {
      const response = await call("supervisor-token", "/api/staff/reports/export?agencyId=agency-1");
      expect(response.status).toBe(403);
      expect((await response.json()).code).toBe("export_approval_required");
      // Navigators have no case export at all; supervisors only for their own agency.
      expect((await call("care-token", "/api/staff/reports/export?agencyId=agency-1")).status).toBe(403);
      expect((await (await call("supervisor-token", "/api/staff/reports/export?agencyId=agency-2")).json()).code).toBe("agency_scope");
    });

    it("refuses pending, self-approved, used, expired, other-person and other-scope approvals", async () => {
      approval("a-pending", { status: "pending", decided_by: null, decided_at: null });
      approval("a-self", { decided_by: "user-supervisor-token" });
      approval("a-used", { used_at: Date.now() - 100 });
      approval("a-expired", { decided_at: Date.now() - 25 * 60 * 60 * 1000 });
      approval("a-other", { requested_by: "user-admin2-token" });
      approval("a-scope", { scope_id: "agency-2" });
      for (const id of ["a-pending", "a-self", "a-used", "a-expired", "a-other", "a-scope"]) {
        const response = await call("supervisor-token", `/api/staff/reports/export?approval=${id}&agencyId=agency-1`);
        expect(response.status, id).toBe(403);
      }
      expect(state.executed.filter(({ sql }) => sql.startsWith("UPDATE export_approvals"))).toEqual([]);
    });

    it("exports one agency's cases once with a valid approval, marks it used, and audits it", async () => {
      approval("a-good");
      const response = await call("supervisor-token", "/api/staff/reports/export?approval=a-good&agencyId=agency-1");
      expect(response.status).toBe(200);
      expect(await response.text()).toContain(CLIENT_NAME);
      const consumed = state.executed.find(({ sql }) => sql.startsWith("UPDATE export_approvals SET used_at"));
      expect(consumed?.params[1]).toBe("a-good");
      const exported = state.executed.find(({ sql, params }) => sql.includes("admin_audit_log") && params.includes("DATA_EXPORTED"));
      expect(JSON.parse(String(exported?.params[5]))).toMatchObject({ exportType: "case-report-csv", filters: { agencyId: "agency-1", approvalId: "a-good", approvedBy: "user-admin-token" } });
      expect(audits("EXPORT_DOWNLOADED")).toHaveLength(1);
    });

    it("refuses the pseudonymous study CSV without an approval (403)", async () => {
      expect((await call("researcher-token", "/api/research/studies/study-1/export.csv")).status).toBe(403);
      approval("s-good", { export_type: "research-study-csv", scope_type: "study", scope_id: "study-1", requested_by: "user-researcher-token" });
      const response = await call("researcher-token", "/api/research/studies/study-1/export.csv?approval=s-good");
      expect(response.status).toBe(200);
      expect(await response.text()).toContain("STUDY-1A2B3C4D");
    });

    it("lets staff request exports within their access, with a clean reason", async () => {
      const body = (value: Record<string, unknown>) => ({ method: "POST", body: JSON.stringify(value) });
      expect((await call("researcher-token", "/api/exports/requests", body({ exportType: "case-report-csv", agencyId: "agency-1", reason: "Quarterly reconciliation" }))).status).toBe(403);
      expect((await call("supervisor-token", "/api/exports/requests", body({ exportType: "case-report-csv", agencyId: "agency-1", reason: "Call 209-555-0199 about it" }))).status).toBe(400);
      expect((await call("supervisor-token", "/api/exports/requests", body({ exportType: "case-report-csv", reason: "Quarterly reconciliation" }))).status).toBe(400);
      expect((await call("care-token", "/api/exports/requests", body({ exportType: "case-report-csv", agencyId: "agency-1", reason: "Quarterly reconciliation" }))).status).toBe(403);
      expect((await call("supervisor-token", "/api/exports/requests", body({ exportType: "case-report-csv", agencyId: "agency-2", reason: "Quarterly reconciliation" }))).status).toBe(403);
      const created = await call("researcher-token", "/api/exports/requests", body({ exportType: "research-study-csv", studyId: "study-1", reason: "Interim analysis for the steering group" }));
      expect(created.status).toBe(201);
      expect(state.executed.some(({ sql }) => sql.startsWith("INSERT INTO export_approvals"))).toBe(true);
      expect(audits("EXPORT_REQUESTED")).toHaveLength(1);
    });

    it("needs an administrator other than the requester to approve", async () => {
      approval("r-1", { status: "pending", decided_by: null, decided_at: null, requested_by: "user-admin-token" });
      expect((await call("admin-token", "/api/admin/export-requests/r-1/approve", { method: "POST", body: "{}" })).status).toBe(403);
      expect((await call("care-token", "/api/admin/export-requests/r-1/approve", { method: "POST", body: "{}" })).status).toBe(403);
      const approved = await call("admin2-token", "/api/admin/export-requests/r-1/approve", { method: "POST", body: "{}" });
      expect(approved.status).toBe(200);
      expect((await approved.json()).request.status).toBe("approved");
      expect(audits("EXPORT_APPROVED")).toHaveLength(1);
    });
  });

  describe("intake free text (brief (e)5)", () => {
    const intake = (value: Record<string, unknown>) => call(null, "/api/intake", { method: "POST", body: JSON.stringify({ needs: ["Food"], consent: true, ...value }) });

    it("refuses identifiers in the free text and caps it at 500 characters", async () => {
      expect((await intake({ situation: "Call me at 209-555-0199 tonight" })).status).toBe(400);
      expect((await intake({ situation: "Email me at someone@example.test" })).status).toBe(400);
      expect((await intake({ situation: "x".repeat(501) })).status).toBe(400);
      expect((await intake({ name: "Jane 2095550199" })).status).toBe(400);
      expect((await intake({ phone: "12345" })).status).toBe(400);
      expect(state.executed.some(({ sql }) => sql.includes("INSERT INTO referral_cases"))).toBe(false);
    });

    it("stores no placeholder name and copies no intake text into the case timeline", async () => {
      const response = await intake({ situation: "Need food for two kids this week" });
      expect(response.status).toBe(201);
      const created = state.executed.find(({ sql }) => sql.includes("INSERT INTO referral_cases"))!;
      const stored = JSON.parse(String(created.params.find((value) => typeof value === "string" && value.startsWith("{\"name\""))));
      expect(stored.name).toBeNull();
      expect(JSON.stringify(created.params)).not.toContain("ZipShift client");
      const event = state.executed.find(({ sql }) => sql.includes("INSERT INTO case_events"))!;
      expect(String(event.params[4])).not.toContain("Need food");
      expect(event.params).toContain("test-build-001");
    });
  });

  describe("access audit and build ID", () => {
    it("audits identified case views by staff, not clients' own views", async () => {
      expect((await call("care-token", "/api/staff/cases")).status).toBe(200);
      const rows = audits("CASE_LIST_VIEWED");
      expect(rows).toHaveLength(1);
      expect(rows[0].params.slice(1, 4)).toEqual(["user-care-token", "navigator", "care_team"]);
      expect(rows[0].params[11]).toBe("test-build-001");
      await call("client-token", "/api/cases/mine");
      expect(audits()).toHaveLength(1);
    });

    it("audits failed and successful sign-ins", async () => {
      expect((await call(null, "/api/auth/login", { method: "POST", body: JSON.stringify({ email: "nobody@example.test", password: "wrong-password" }) })).status).toBe(401);
      expect(audits("LOGIN_FAILED")).toHaveLength(1);
      expect(JSON.stringify(audits("LOGIN_FAILED")[0].params)).not.toContain("nobody@example.test");
      expect((await call(null, "/api/auth/login", { method: "POST", body: JSON.stringify({ email: "login@example.test", password: "CorrectHorse123!" }) })).status).toBe(200);
      expect(audits("LOGIN_SUCCEEDED")[0]?.params[1]).toBe("user-login");
    });

    it("stamps the build ID on field-test events", async () => {
      expect((await call(null, "/api/analytics/field-event", { method: "POST", body: JSON.stringify({ eventType: "guided_start", sessionKey: "abcdefghijkl12" }) })).status).toBe(204);
      const insert = state.executed.find(({ sql }) => sql.startsWith("INSERT INTO field_test_events"))!;
      expect(insert.sql).toContain("build_id");
      expect(insert.params).toContain("test-build-001");
    });

    it("never writes UPDATE or DELETE against access_audit", () => {
      expect(state.executed.filter(({ sql }) => /^(UPDATE|DELETE)\b[^;]*access_audit/i.test(sql))).toEqual([]);
    });
  });

  it("keeps research pseudonymisation fail-closed: no secret, no export (503)", async () => {
    const saved = process.env.RESEARCH_PSEUDONYM_SECRET;
    process.env.RESEARCH_PSEUDONYM_SECRET = "too-short";
    try {
      expect((await call("researcher-token", "/api/research/studies/study-1/export.csv")).status).toBe(503);
      expect((await call("care-token", "/api/staff/reports/export")).status).toBe(503);
    } finally {
      process.env.RESEARCH_PSEUDONYM_SECRET = saved;
    }
  });
});
