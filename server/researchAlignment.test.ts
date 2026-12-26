import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { STAFF_ROLES, legacyAccountFor, type StaffRole } from "../shared/permissions";

/**
 * Research alignment (docs/research-alignment-2026-12.md) over HTTP against the real Express app,
 * with an in-memory stand-in for MySQL: the directory steward queue (listing problem reports)
 * and pathway-audit task events (Route to Help D3) with inter-rater agreement and CSV export.
 */
type Row = Record<string, any>;
const state = vi.hoisted(() => ({
  executed: [] as Array<{ sql: string; params: unknown[] }>,
  sessions: {} as Record<string, Row>,
  usersById: {} as Record<string, Row>,
  memberships: {} as Record<string, Row>,
  workItems: [] as Row[],
  audits: [] as Row[],
  studyMembers: new Set<string>(),
  approvals: [] as Row[],
}));

const AUDIT_COLUMNS = "id, study_id, attempt_key, rater_id, scenario_id, scenario_version, listing_id, channel, attempt_date, start_at, end_at, elapsed_seconds, event_sequence_json, contact_status, requirement_encountered, redirect_destination, capacity_status_observed, actionable_contact, dead_end, failure_reason, missingness_code, condition_assignment, tool_version, protocol_version, notes_redacted, created_at, recorded_by".split(", ");

function fakeQuery(sql: string, params: unknown[]): Row[] {
  const text = sql.replace(/\s+/g, " ");
  if (text.startsWith("SELECT id, agency_id, role, team FROM staff_memberships WHERE user_id = ?")) return state.memberships[String(params[0])] ? [state.memberships[String(params[0])]] : [];
  if (text.includes("FROM work_items WHERE kind = 'directory_report'")) {
    let rows = state.workItems;
    if (text.includes("AND state = 'open'")) rows = rows.filter((row) => row.state === "open");
    if (text.includes("AND state <> 'open'")) rows = rows.filter((row) => row.state !== "open");
    if (text.includes("AND id = ?")) rows = rows.filter((row) => row.id === params[0]);
    return rows;
  }
  if (text.startsWith("SELECT id FROM studies WHERE id = ?")) return params[0] === "study-1" ? [{ id: "study-1" }] : [];
  if (text.includes("FROM studies s JOIN study_memberships m")) return params[1] === "study-1" && state.studyMembers.has(String(params[0])) ? [{ id: "study-1" }] : [];
  if (text.includes("FROM export_approvals WHERE id = ?")) return state.approvals.filter((row) => row.id === params[0]);
  if (text.includes("FROM pathway_audit_attempts WHERE study_id = ?")) return state.audits.filter((row) => row.study_id === params[0]).sort((a, b) => a.created_at - b.created_at);
  return [];
}

function fakeExecute(sql: string, params: unknown[]) {
  const text = sql.replace(/\s+/g, " ");
  state.executed.push({ sql: text, params });
  let affectedRows = 1;
  if (text.startsWith("UPDATE work_items SET state = 'done'")) {
    const item = state.workItems.find((row) => row.id === params[2]);
    if (item) Object.assign(item, { state: "done", completed_at: params[0], completed_by: params[1] }); else affectedRows = 0;
  } else if (text.startsWith("UPDATE work_items SET state = 'open'")) {
    const item = state.workItems.find((row) => row.id === params[0]);
    if (item) Object.assign(item, { state: "open", completed_at: null, completed_by: null }); else affectedRows = 0;
  } else if (text.startsWith("UPDATE export_approvals SET used_at = ?")) {
    const approval = state.approvals.find((row) => row.id === params[1] && row.status === "approved" && !row.used_at);
    if (approval) approval.used_at = params[0]; else affectedRows = 0;
  } else if (text.startsWith("INSERT INTO pathway_audit_attempts")) {
    const row: Row = {};
    AUDIT_COLUMNS.forEach((column, index) => { row[column] = params[index]; });
    state.audits.push(row);
  }
  return [{ affectedRows }, []];
}

vi.mock("mysql2/promise", () => {
  const pool = {
    query: async (sql: string, params: unknown[] = []) => [fakeQuery(sql, params), []],
    execute: async (sql: string, params: unknown[] = []) => fakeExecute(sql, params),
    getConnection: async () => ({ ...pool, beginTransaction: async () => undefined, commit: async () => undefined, rollback: async () => undefined, release: () => undefined }),
    end: async () => undefined,
  };
  const createPool = () => pool;
  return { createPool, default: { createPool } };
});

vi.mock("./db/repositories", () => ({
  authRepository: {
    getSession: async (id: string, currentTime: number) => {
      const session = state.sessions[id];
      const user = session && state.usersById[session.user_id];
      if (!session || !user || Number(session.expires_at) <= currentTime) return null;
      return { ...session, email: user.email, display_name: user.display_name, role: user.role, specialist_role: user.specialist_role };
    },
    getActiveUserByEmail: async () => null,
  },
  clientProfileRepository: { getByUserId: async () => null },
  directoryRepository: { search: async () => [] },
}));

const TEAM: Partial<Record<StaffRole, string>> = { clinical: "sud_specialist", peer: "peer_support_specialist", navigator: "care_coordinator", outreach: "care_coordinator", supervisor: "care_coordinator" };
const token = (role: string) => `${role}-token`;

function seedStaff() {
  const timestamp = Date.now();
  for (const role of STAFF_ROLES) {
    const userId = `user-${role}`;
    const team = (TEAM[role] ?? null) as any;
    const account = legacyAccountFor(role, team);
    state.usersById[userId] = { id: userId, email: `${role}@example.test`, display_name: `Staff ${role}`, role: account.role, specialist_role: account.specialistRole, is_active: 1 };
    state.memberships[userId] = { id: `membership-${role}`, agency_id: "agency-a", role, team };
    state.sessions[token(role)] = { id: token(role), user_id: userId, expires_at: timestamp + 3_600_000, created_at: timestamp, last_seen_at: timestamp, mfa_verified_at: timestamp };
  }
}

let server: Server;
let baseUrl = "";
let listingId = "";
const call = (role: string | null, route: string, init: RequestInit = {}) => fetch(`${baseUrl}${route}`, { ...init, headers: { "content-type": "application/json", ...(role ? { "x-session-id": token(role) } : {}), ...(init.headers || {}) } });
const saved = { DATABASE_URL: process.env.DATABASE_URL, RESEARCH_PSEUDONYM_SECRET: process.env.RESEARCH_PSEUDONYM_SECRET, DB_AUTO_MIGRATE: process.env.DB_AUTO_MIGRATE, MFA_ENCRYPTION_KEY: process.env.MFA_ENCRYPTION_KEY };

beforeAll(async () => {
  process.env.DATABASE_URL = "mysql://test@127.0.0.1:3306/zipshift_test";
  process.env.RESEARCH_PSEUDONYM_SECRET = "test-research-pseudonym-secret-0123456789";
  process.env.DB_AUTO_MIGRATE = "0";
  process.env.MFA_ENCRYPTION_KEY = "test-mfa-encryption-key-0123456789-abcdef";
  const { createZipShiftApp } = await import("./index");
  const { PUBLIC_DIRECTORY_LISTINGS } = await import("./directoryListings");
  listingId = PUBLIC_DIRECTORY_LISTINGS[0].id;
  server = createServer(await createZipShiftApp({ serveStatic: false }));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server did not bind.");
  baseUrl = `http://127.0.0.1:${address.port}`;
  await fetch(`${baseUrl}/api/setup/status`);
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  for (const [name, value] of Object.entries(saved)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
});
beforeEach(() => {
  state.executed.length = 0; state.workItems.length = 0; state.audits.length = 0; state.studyMembers.clear(); state.approvals.length = 0;
  for (const key of Object.keys(state.sessions)) delete state.sessions[key];
  seedStaff();
});

describe("directory steward queue (listing problem reports)", () => {
  beforeEach(() => {
    state.workItems.push(
      { id: "wi-1", source_type: "directory_listing", source_id: listingId, state: "open", payload_json: JSON.stringify({ providerId: listingId, reason: "phone", source: "public_report", note: "New number is 209-555-0100" }), created_at: 1000, completed_at: null, case_id: null },
      { id: "wi-2", source_type: "handoff", source_id: "handoff-secret", state: "open", payload_json: JSON.stringify({ providerId: listingId, reason: null }), created_at: 2000, completed_at: null, case_id: "case-secret" },
      { id: "wi-3", source_type: "directory_listing", source_id: listingId, state: "done", payload_json: JSON.stringify({ providerId: listingId, reason: "hours" }), created_at: 500, completed_at: 900, case_id: null },
    );
  });

  it("lists open reports with listing, reason, note and time, never a case or handoff id", async () => {
    const response = await call("steward", "/api/staff/directory/reports");
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.canResolve).toBe(true);
    expect(body.reports.map((report: Row) => report.id)).toEqual(["wi-1", "wi-2"]);
    expect(body.reports[0]).toMatchObject({ listingId, reason: "phone", note: "New number is 209-555-0100", source: "public_report", status: "open", createdAt: 1000 });
    expect(body.reports[0].listingName).toBeTruthy();
    expect(body.reports[1]).toMatchObject({ source: "handoff_dead_end", reason: "dead_end" });
    expect(JSON.stringify(body)).not.toContain("case-secret");
    expect(JSON.stringify(body)).not.toContain("handoff-secret");
  });

  it("filters resolved and all", async () => {
    expect((await (await call("steward", "/api/staff/directory/reports?status=resolved")).json()).reports.map((r: Row) => r.id)).toEqual(["wi-3"]);
    expect((await (await call("steward", "/api/staff/directory/reports?status=all")).json()).reports).toHaveLength(3);
  });

  it("lets a steward and an org admin resolve and reopen; suggest-only roles read but cannot resolve", async () => {
    const resolve = (role: string, id: string, status: string) => call(role, `/api/staff/directory/reports/${id}`, { method: "PATCH", body: JSON.stringify({ status }) });
    const resolved = await resolve("steward", "wi-1", "resolved");
    expect(resolved.status).toBe(200);
    expect((await resolved.json()).report).toMatchObject({ id: "wi-1", status: "resolved" });
    expect(state.workItems[0].completed_by).toBe("user-steward");
    expect((await resolve("org_admin", "wi-1", "open")).status).toBe(200);
    expect(state.workItems[0].state).toBe("open");
    const navigatorRead = await call("navigator", "/api/staff/directory/reports");
    expect(navigatorRead.status).toBe(200);
    expect((await navigatorRead.json()).canResolve).toBe(false);
    const refused = await resolve("navigator", "wi-1", "resolved");
    expect(refused.status).toBe(403);
    expect((await refused.json()).code).toBe("steward_only");
    expect((await resolve("steward", "wi-1", "deleted")).status).toBe(400);
    expect((await resolve("steward", "missing", "resolved")).status).toBe(404);
  });

  it("refuses roles without directory.edit and signed-out callers", async () => {
    expect((await call("researcher", "/api/staff/directory/reports")).status).toBe(403);
    expect((await call("research_coder", "/api/staff/directory/reports")).status).toBe(403);
    expect((await call(null, "/api/staff/directory/reports")).status).toBe(401);
  });
});

describe("pathway-audit task events (Route to Help D3)", () => {
  const attempt = (overrides: Row = {}) => ({
    attemptKey: "A-001", raterId: "R1", scenarioId: "S-shelter-tonight", scenarioVersion: "1.0", listingId, channel: "phone", attemptDate: "2026-12-20",
    startAt: Date.parse("2026-12-20T17:00:00Z"), endAt: Date.parse("2026-12-20T17:12:30Z"),
    events: [{ seq: 1, type: "call_placed", at: Date.parse("2026-12-20T17:00:00Z") }, { seq: 2, type: "voicemail", at: Date.parse("2026-12-20T17:01:00Z") }],
    contactStatus: "reached_voicemail", requirementEncountered: "not_disclosed", actionableContact: false, deadEnd: true, failureReason: "no_answer",
    notesRedacted: "Left a message; my callback is 209-555-0199, email tester@example.com", ...overrides,
  });
  const post = (role: string, body: unknown, study = "study-1") => call(role, `/api/research/studies/${study}/pathway-audits`, { method: "POST", body: JSON.stringify(body) });

  it("records an attempt for a study member with elapsed time, ordered events and a redacted note", async () => {
    state.studyMembers.add("user-researcher");
    const response = await post("researcher", attempt());
    expect(response.status).toBe(201);
    const { attempt: saved } = await response.json();
    expect(saved.elapsedSeconds).toBe(750);
    expect(saved.notesRedacted).not.toContain("209-555-0199");
    expect(saved.notesRedacted).not.toContain("tester@example.com");
    expect(state.audits).toHaveLength(1);
    expect(state.audits[0]).toMatchObject({ study_id: "study-1", attempt_key: "A-001", rater_id: "R1", listing_id: listingId, actionable_contact: false, dead_end: true, recorded_by: "user-researcher" });
    expect(JSON.parse(state.audits[0].event_sequence_json).map((event: Row) => event.type)).toEqual(["call_placed", "voicemail"]);
  });

  it("refuses non-members, unknown listings, invalid codes and roles without research capabilities", async () => {
    expect((await post("researcher", attempt())).status).toBe(403);
    state.studyMembers.add("user-researcher");
    expect((await post("researcher", attempt({ listingId: "ZS-D-9999" }))).status).toBe(400);
    expect((await post("researcher", attempt({ contactStatus: "maybe" }))).status).toBe(400);
    expect((await post("researcher", attempt({ actionableContact: true, deadEnd: true }))).status).toBe(400);
    expect((await post("navigator", attempt())).status).toBe(403);
    expect((await post("steward", attempt())).status).toBe(403);
    expect(state.audits).toHaveLength(0);
  });

  it("lets a research coder record a second rating and reports agreement per item", async () => {
    state.studyMembers.add("user-researcher"); state.studyMembers.add("user-research_coder");
    expect((await post("researcher", attempt())).status).toBe(201);
    expect((await post("research_coder", attempt({ raterId: "R2", failureReason: "disconnected" }))).status).toBe(201);
    expect((await post("researcher", attempt({ attemptKey: "A-002", contactStatus: "reached_person", actionableContact: true, deadEnd: false, failureReason: "none" }))).status).toBe(201);
    expect((await post("research_coder", attempt({ attemptKey: "A-002", raterId: "R2", contactStatus: "reached_person", actionableContact: true, deadEnd: false, failureReason: "none" }))).status).toBe(201);
    const response = await call("researcher", "/api/research/studies/study-1/pathway-audits");
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.attempts).toHaveLength(4);
    expect(body.agreement.doubleCodedAttempts).toBe(2);
    const item = (name: string) => body.agreement.items.find((entry: Row) => entry.item === name);
    expect(item("contactStatus")).toMatchObject({ pairs: 2, agreements: 2, percentAgreement: 100, kappa: 1 });
    expect(item("failureReason")).toMatchObject({ pairs: 2, agreements: 1, percentAgreement: 50 });
  });

  it("refuses the CSV without a second-approver export approval", async () => {
    state.studyMembers.add("user-researcher");
    const response = await call("researcher", "/api/research/studies/study-1/pathway-audits.csv");
    expect(response.status).toBe(403);
    expect((await response.json()).code).toBe("export_approval_required");
  });

  it("exports D3-named CSV columns with an approval and records the export in the audit log", async () => {
    state.studyMembers.add("user-researcher");
    state.approvals.push({ id: "approval-1", export_type: "pathway-audit-csv", scope_type: "study", scope_id: "study-1", status: "approved", requested_by: "user-researcher", decided_by: "user-org_admin", decided_at: Date.now() - 1000, used_at: null, requested_at: Date.now() - 5000 });
    await post("researcher", attempt());
    const response = await call("researcher", "/api/research/studies/study-1/pathway-audits.csv?approval=approval-1");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/csv");
    const csv = await response.text();
    const [header, first] = csv.split("\n");
    expect(header).toContain('"attempt_id","rater_id","scenario_id"');
    expect(header).toContain('"actionable_contact"');
    expect(first).toContain('"A-001","R1"');
    expect(first).toContain("1:call_placed@2026-12-20T17:00:00.000Z > 2:voicemail@2026-12-20T17:01:00.000Z");
    expect(state.executed.some((entry) => entry.sql.includes("INSERT INTO") && JSON.stringify(entry.params).includes("pathway-audit-csv"))).toBe(true);
    expect(state.approvals[0].used_at).toBeTruthy();
    // Single use: the same approval cannot download twice.
    expect((await call("researcher", "/api/research/studies/study-1/pathway-audits.csv?approval=approval-1")).status).toBe(403);
  });
});
