import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { STAFF_ROLES, can, legacyAccountFor, type StaffRole } from "../shared/permissions";
import { INVITE_TTL_MS } from "../shared/permissions";

/**
 * PR 2 acceptance tests over HTTP against the real Express app, with an
 * in-memory stand-in for MySQL. Every staff role gets a signed-in, MFA-verified
 * session; the fake database answers the handful of queries these flows need
 * and records every write.
 */
type Row = Record<string, any>;
const state = vi.hoisted(() => ({
  executed: [] as Array<{ sql: string; params: unknown[] }>,
  queries: [] as Array<{ sql: string; params: unknown[] }>,
  sessions: {} as Record<string, Row>,
  usersById: {} as Record<string, Row>,
  memberships: {} as Record<string, Row>,
  invites: [] as Row[],
}));

const AGENCY_A = "agency-a";
const PARTNER_AGENCY = "agency-partner";
const HANDOFFS = [
  { id: "handoff-partner", case_id: "case-1", from_team: "care_coordinator", to_team: "intake_specialist", status: "pending", to_agency_id: PARTNER_AGENCY, from_agency_id: AGENCY_A, case_number: "CASE-P", service_category: "Housing", priority: "standard", created_at: 1 },
  { id: "handoff-other", case_id: "case-2", from_team: "care_coordinator", to_team: "sud_specialist", status: "pending", to_agency_id: AGENCY_A, from_agency_id: AGENCY_A, case_number: "CASE-A", service_category: "SUD", priority: "standard", created_at: 2 },
];

function fakeQuery(sql: string, params: unknown[]): Row[] {
  const text = sql.replace(/\s+/g, " ");
  state.queries.push({ sql: text, params });
  if (text.startsWith("SELECT id, role, is_active FROM staff_memberships WHERE user_id = ? AND agency_id = ?")) {
    const membership = state.memberships[String(params[0])];
    return membership && membership.agency_id === params[1] ? [{ id: membership.id, role: membership.role, is_active: membership.is_active ?? 1 }] : [];
  }
  if (text.startsWith("SELECT id, agency_id, role, team FROM staff_memberships WHERE user_id = ?")) return state.memberships[String(params[0])] ? [state.memberships[String(params[0])]] : [];
  if (text.includes("FROM invites i JOIN agencies a ON a.id = i.agency_id WHERE i.token_hash = ?")) return state.invites.filter((invite) => invite.token_hash === params[0]).map((invite) => ({ ...invite, agency_name: "Agency A" }));
  if (text.includes("FROM invites WHERE token_hash = ?")) return state.invites.filter((invite) => invite.token_hash === params[0]);
  if (text.startsWith("SELECT id FROM app_users WHERE email = ?")) return Object.values(state.usersById).filter((user) => user.email === params[0]);
  if (text.startsWith("SELECT id, agency_type FROM agencies WHERE id = ?")) return [{ id: params[0], agency_type: params[0] === PARTNER_AGENCY ? "partner" : "program" }];
  if (text.includes("FROM care_team_handoffs h JOIN referral_cases c ON c.id = h.case_id LEFT JOIN agencies fa")) return HANDOFFS.filter((handoff) => handoff.to_agency_id === params[0] && (params.length < 2 || handoff.to_team === params[1]));
  if (text.startsWith("SELECT id, case_id, from_team, to_team, to_agency_id FROM care_team_handoffs WHERE id = ?")) return HANDOFFS.filter((handoff) => handoff.id === params[0]);
  if (text.includes("FROM referral_cases c WHERE c.id = ? AND")) return [{ id: params[0], agency_id: AGENCY_A, assigned_to: "someone", status: "new", created_at: 1, housing_status: null, sdoh_consent: 0 }];
  if (text.includes("FROM intake_packet_forms WHERE active = TRUE AND id IN")) return (params as string[]).map((id) => ({ id, required_role: id === "form-sud" ? "sud_specialist" : "intake_specialist" }));
  if (text.includes("FROM case_document_files f LEFT JOIN intake_packet_forms p ON p.id = f.packet_form_id WHERE f.id = ?")) return [{ case_id: "case-1", status: "uploaded", required_role: "sud_specialist", storage_key: "k" }];
  if (text.includes("SELECT COUNT(*) AS count FROM app_users WHERE role = 'admin'")) return [{ count: 0 }];
  if (text.startsWith("SELECT id, agency_id FROM referral_cases WHERE id = ?")) return [{ id: params[0], agency_id: AGENCY_A }];
  if (text.startsWith("SELECT user_id FROM staff_memberships WHERE agency_id = ? AND role = 'supervisor'")) return [{ user_id: "user-supervisor" }];
  return [];
}

function fakeExecute(sql: string, params: unknown[]) {
  const text = sql.replace(/\s+/g, " ");
  state.executed.push({ sql: text, params });
  let affectedRows = 1;
  if (text.startsWith("INSERT INTO invites")) {
    const [id, email, display_name, role, agency_id, team, token_hash, created_by, created_at, expires_at] = params as any[];
    state.invites.push({ id, email, display_name, role, agency_id, team, token_hash, created_by, created_at, expires_at, accepted_at: null, revoked_at: null });
  } else if (text.startsWith("UPDATE invites SET accepted_at = ?")) {
    const [acceptedAt, userId, id, nowMs] = params as any[];
    const invite = state.invites.find((item) => item.id === id && !item.accepted_at && !item.revoked_at && item.expires_at > nowMs);
    if (invite) { invite.accepted_at = acceptedAt; invite.accepted_user_id = userId; } else affectedRows = 0;
  } else if (text.startsWith("INSERT INTO app_users")) {
    const [id, email, display_name, password_hash, role, specialist_role] = params as any[];
    state.usersById[id] = { id, email, display_name, password_hash, role, specialist_role, is_active: 1, failed_login_count: 0, locked_until: null };
  } else if (text.startsWith("INSERT INTO staff_memberships") && text.includes("'org_admin'")) {
    const [id, user_id, agency_id] = params as any[];
    state.memberships[user_id] = { id, agency_id, role: "org_admin", team: null, is_active: 1 };
  } else if (text.startsWith("INSERT INTO staff_memberships")) {
    const [id, user_id, agency_id, role, team] = params as any[];
    state.memberships[user_id] = { id, agency_id, role, team };
  } else if (text.startsWith("UPDATE app_users SET role = 'admin', specialist_role = NULL")) {
    const user = state.usersById[String(params[1])];
    if (user && user.is_active) { user.role = "admin"; user.specialist_role = null; } else affectedRows = 0;
  } else if (text.startsWith("UPDATE staff_memberships SET role = 'org_admin'")) {
    const membership = Object.values(state.memberships).find((item) => item.id === params[1]);
    if (membership) { membership.role = "org_admin"; membership.team = null; membership.is_active = 1; } else affectedRows = 0;
  } else if (text.startsWith("INSERT INTO app_sessions")) {
    const [id, user_id, expires_at, created_at, last_seen_at, mfa_verified_at] = params as any[];
    state.sessions[id] = { id, user_id, expires_at, created_at, last_seen_at, mfa_verified_at };
  } else if (text.startsWith("UPDATE app_users SET locked_until = CASE")) {
    const [threshold, lockUntil, , id] = params as any[];
    const user = state.usersById[id];
    if (user) {
      if (user.failed_login_count + 1 >= threshold) { user.locked_until = lockUntil; user.failed_login_count = 0; } else user.failed_login_count += 1;
    }
  } else if (text.startsWith("UPDATE app_users SET failed_login_count = 0")) {
    const user = state.usersById[String(params[0])];
    if (user) { user.failed_login_count = 0; user.locked_until = null; }
  } else if (text.startsWith("DELETE FROM app_sessions WHERE id = ?")) {
    delete state.sessions[String(params[0])];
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
    getActiveUserByEmail: async (email: string) => Object.values(state.usersById).find((user) => user.email === email && user.is_active) ?? null,
  },
  clientProfileRepository: { getByUserId: async () => null },
  directoryRepository: { search: async () => [] },
}));

const here = path.dirname(fileURLToPath(import.meta.url));
const TEAM: Partial<Record<StaffRole, string>> = { clinical: "sud_specialist", peer: "peer_support_specialist", navigator: "care_coordinator", outreach: "care_coordinator", supervisor: "care_coordinator" };
const token = (role: string) => `${role}-token`;

function seedStaff() {
  const timestamp = Date.now();
  for (const role of STAFF_ROLES) {
    const userId = `user-${role}`;
    const team = (TEAM[role] ?? null) as any;
    const account = legacyAccountFor(role, team);
    state.usersById[userId] = { id: userId, email: `${role}@example.test`, display_name: `Staff ${role}`, role: account.role, specialist_role: account.specialistRole, is_active: 1, failed_login_count: 0, locked_until: null };
    state.memberships[userId] = { id: `membership-${role}`, agency_id: role === "partner_intake" ? PARTNER_AGENCY : AGENCY_A, role, team };
    state.sessions[token(role)] = { id: token(role), user_id: userId, expires_at: timestamp + 3_600_000, created_at: timestamp, last_seen_at: timestamp, mfa_verified_at: timestamp };
  }
}

describe("PR 2: roles, agencies, MFA, invites", () => {
  let server: Server;
  let baseUrl = "";
  const saved = { DATABASE_URL: process.env.DATABASE_URL, RESEARCH_PSEUDONYM_SECRET: process.env.RESEARCH_PSEUDONYM_SECRET, DB_AUTO_MIGRATE: process.env.DB_AUTO_MIGRATE, MFA_ENCRYPTION_KEY: process.env.MFA_ENCRYPTION_KEY, ADMIN_BOOTSTRAP_TOKEN: process.env.ADMIN_BOOTSTRAP_TOKEN };
  const call = (sessionToken: string | null, route: string, init: RequestInit = {}) => fetch(`${baseUrl}${route}`, { ...init, headers: { "content-type": "application/json", ...(sessionToken ? { "x-session-id": sessionToken } : {}), ...(init.headers || {}) } });
  const json = async (response: Response) => { const text = await response.text(); try { return text ? JSON.parse(text) : {}; } catch { return { raw: text }; } };

  beforeAll(async () => {
    process.env.DATABASE_URL = "mysql://test@127.0.0.1:3306/zipshift_test";
    process.env.RESEARCH_PSEUDONYM_SECRET = "test-research-pseudonym-secret-0123456789";
    process.env.DB_AUTO_MIGRATE = "0";
    process.env.MFA_ENCRYPTION_KEY = "test-mfa-encryption-key-0123456789-abcdef";
    delete process.env.ADMIN_BOOTSTRAP_TOKEN;
    const { createZipShiftApp } = await import("./index");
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
    state.executed.length = 0; state.queries.length = 0; state.invites.length = 0;
    for (const key of Object.keys(state.sessions)) delete state.sessions[key];
    for (const key of Object.keys(state.usersById)) delete state.usersById[key];
    for (const key of Object.keys(state.memberships)) delete state.memberships[key];
    seedStaff();
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it("classifies every route the server registers in the route policy table", async () => {
    const { findRoutePolicy, ROUTE_POLICIES } = await import("./routePolicy");
    // Routes registered in index.ts, plus the public directory routes (directoryListings.ts) and intake form routes (intakeFormRoutes.ts).
    const source = ["index.ts", "directoryListings.ts", "intakeFormRoutes.ts"].map((file) => readFileSync(path.join(here, file), "utf8")).join("\n");
    const routes = Array.from(source.matchAll(/app\.(get|post|put|patch|delete)\("(\/api\/[^"*]+)"/g)).map(([, method, route]) => ({ method: method.toUpperCase(), route }));
    expect(routes.length).toBeGreaterThan(100);
    for (const { method, route } of routes) expect(findRoutePolicy(method, route.replace(/:[A-Za-z]+/g, "test-id")), `${method} ${route}`).not.toBeNull();
    // ...and nothing in the table points at a route that no longer exists.
    const registered = new Set(routes.map(({ method, route }) => `${method} ${route}`));
    for (const entry of ROUTE_POLICIES) expect(registered.has(`${entry.method} ${entry.path}`), `${entry.method} ${entry.path}`).toBe(true);
  });

  it("matrix: every role hits every capability route and gets exactly what the table gives it", async () => {
    const { ROUTE_POLICIES } = await import("./routePolicy");
    const { RESEARCHER_FORBIDDEN_MESSAGE } = await import("./researchAccess");
    const mismatches: string[] = [];
    for (const entry of ROUTE_POLICIES) {
      if (entry.policy.access !== "capability") continue;
      const anyOf = entry.policy.anyOf;
      const route = entry.path.replace(/:[A-Za-z]+/g, "test-id");
      for (const role of STAFF_ROLES) {
        const response = await call(token(role), route, { method: entry.method, body: entry.method === "GET" || entry.method === "DELETE" ? undefined : "{}" });
        const body = await json(response);
        const refused = response.status === 403 && (body.code === "capability_required" || body.error === RESEARCHER_FORBIDDEN_MESSAGE);
        const allowed = anyOf.some((capability) => can(role, capability));
        if (allowed === refused) mismatches.push(`${role} ${entry.method} ${entry.path}: expected ${allowed ? "access" : "403"}, got ${response.status} ${body.code || ""}`);
      }
    }
    expect(mismatches).toEqual([]);
  });

  it("scopes the case list to own caseload, team, agency handoffs, or break-glass", async () => {
    const scopeSqlFor = async (role: StaffRole) => {
      state.queries.length = 0;
      expect((await call(token(role), "/api/staff/cases")).status).toBe(200);
      return state.queries.find((query) => query.sql.includes("FROM referral_cases c LEFT JOIN app_users client"))!;
    };
    for (const role of ["peer", "navigator", "outreach", "clinical"] as StaffRole[]) {
      const query = await scopeSqlFor(role);
      expect(query.sql).toContain("c.assigned_to = ?");
      expect(query.params).toContain(`user-${role}`);
    }
    const supervisor = await scopeSqlFor("supervisor");
    expect(supervisor.sql).toContain("c.agency_id = ?");
    expect(supervisor.params).toContain(AGENCY_A);
    const partner = await scopeSqlFor("partner_intake");
    expect(partner.sql).toContain("scope_h.to_agency_id = ?");
    expect(partner.params).toContain(PARTNER_AGENCY);
    const admin = await scopeSqlFor("org_admin");
    expect(admin.sql).toContain("break_glass_grants");
    for (const role of ["steward", "researcher", "research_coder"] as StaffRole[]) expect((await call(token(role), "/api/staff/cases")).status).toBe(403);
  });

  it("refuses peers PHQ-9 and clinical packets on the server", async () => {
    const phq9 = { instrumentKey: "phq9", responses: Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`q${index + 1}`, 1])) };
    expect((await call(token("peer"), "/api/research/participant-controls/control-1/assessments", { method: "POST", body: JSON.stringify(phq9) })).status).toBe(403);
    const researcher = await call(token("researcher"), "/api/research/participant-controls/control-1/assessments", { method: "POST", body: JSON.stringify(phq9) });
    expect(researcher.status).toBe(403);
    expect((await json(researcher)).code).toBe("clinical_forms_restricted");
    expect((await call(token("clinical"), "/api/research/participant-controls/control-1/assessments", { method: "POST", body: JSON.stringify(phq9) })).status).not.toBe(403);

    const packet = { caseId: "case-1", title: "Admission packet", formIds: ["form-sud"] };
    for (const role of ["peer", "navigator", "outreach", "supervisor"] as StaffRole[]) {
      const response = await call(token(role), "/api/intake-library/assemble", { method: "POST", body: JSON.stringify(packet) });
      expect(response.status, role).toBe(403);
    }
    expect((await call(token("clinical"), "/api/intake-library/assemble", { method: "POST", body: JSON.stringify(packet) })).status).toBe(201);
    expect((await call(token("peer"), "/api/intake-library/assemble", { method: "POST", body: JSON.stringify({ ...packet, formIds: ["form-intake"] }) })).status).toBe(201);
    const fileStatus = await call(token("peer"), "/api/care-portal/files/file-1/status", { method: "PATCH", body: JSON.stringify({ status: "review" }) });
    expect(fileStatus.status).toBe(403);
    expect((await json(fileStatus)).code).toBe("clinical_forms_restricted");
  });

  it("shows partner intake only the handoffs addressed to its own agency", async () => {
    const incoming = await json(await call(token("partner_intake"), "/api/staff/handoffs/incoming"));
    expect(incoming.handoffs.map((handoff: Row) => handoff.id)).toEqual(["handoff-partner"]);
    expect(JSON.stringify(incoming)).not.toContain("CASE-A");
    expect((await call(token("partner_intake"), "/api/care-portal/handoffs/handoff-other", { method: "PATCH", body: JSON.stringify({ status: "accepted" }) })).status).toBe(404);
    expect((await call(token("partner_intake"), "/api/care-portal/handoffs/handoff-partner", { method: "PATCH", body: JSON.stringify({ status: "accepted" }) })).status).toBe(200);
    // A clinical specialist answers only for their own team; a navigator for their own agency.
    expect((await call(token("clinical"), "/api/care-portal/handoffs/handoff-other", { method: "PATCH", body: JSON.stringify({ status: "declined" }) })).status).toBe(200);
    expect((await call(token("navigator"), "/api/care-portal/handoffs/handoff-partner", { method: "PATCH", body: JSON.stringify({ status: "accepted" }) })).status).toBe(404);
  });

  it("issues a single-use invite that expires at 72 hours, then requires MFA before staff routes", async () => {
    const created = await call(token("org_admin"), "/api/admin/invites", { method: "POST", body: JSON.stringify({ email: "new.navigator@example.test", role: "navigator", agencyId: AGENCY_A }) });
    expect(created.status).toBe(201);
    const { inviteUrl, expiresAt } = await json(created);
    const inviteToken = new URL(inviteUrl).searchParams.get("invite")!;
    expect(inviteToken.length).toBeGreaterThan(30);
    expect(state.invites[0].token_hash).not.toBe(inviteToken);
    expect(expiresAt - state.invites[0].created_at).toBe(INVITE_TTL_MS);
    expect(JSON.stringify(state.executed)).not.toContain(inviteToken);

    expect((await json(await call(null, `/api/invites/${inviteToken}`))).invite).toMatchObject({ email: "new.navigator@example.test", role: "navigator" });
    const accept = () => call(null, "/api/invites/accept", { method: "POST", body: JSON.stringify({ token: inviteToken, displayName: "New Navigator", password: "NavigatorPass123" }) });
    const first = await accept();
    expect(first.status).toBe(201);
    expect(await json(first)).toMatchObject({ mfaEnrollmentRequired: true });
    expect(Object.values(state.memberships).some((membership) => membership.role === "navigator" && membership.agency_id === AGENCY_A && membership.id !== "membership-navigator")).toBe(true);
    expect((await accept()).status).toBe(410);

    // The new session cannot reach staff routes until MFA is enrolled.
    const sessionId = /zipshift_session=([^;]+)/.exec(first.headers.get("set-cookie") || "")![1];
    const blocked = await call(sessionId, "/api/staff/cases");
    expect(blocked.status).toBe(403);
    expect((await json(blocked)).code).toBe("mfa_required");
    const enroll = await call(sessionId, "/api/auth/mfa/enroll", { method: "POST", body: "{}" });
    expect(enroll.status).toBe(200);
    expect((await json(enroll)).otpauthUri).toMatch(/^otpauth:\/\/totp\//);

    // A second invite is still good just before 72 h and dead just after.
    const second = await json(await call(token("org_admin"), "/api/admin/invites", { method: "POST", body: JSON.stringify({ email: "late@example.test", role: "peer", agencyId: AGENCY_A }) }));
    const secondToken = new URL(second.inviteUrl).searchParams.get("invite")!;
    const realNow = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(second.expiresAt + 1000);
    const late = await call(null, "/api/invites/accept", { method: "POST", body: JSON.stringify({ token: secondToken, displayName: "Late Peer", password: "LatePeerPass123" }) });
    expect(late.status).toBe(410);
    vi.spyOn(Date, "now").mockReturnValue(realNow);
  });

  it("blocks /api/staff/* for staff sessions without MFA, and invited roles never come from typed admin passwords", async () => {
    state.sessions[token("navigator")].mfa_verified_at = null;
    for (const route of ["/api/staff/cases", "/api/staff/reports/summary", "/api/care-portal/queue", "/api/notifications"]) {
      const response = await call(token("navigator"), route);
      expect(response.status, route).toBe(403);
      expect((await json(response)).code).toBe("mfa_required");
    }
    expect((await call(token("navigator"), "/api/auth/me")).status).toBe(200);
    // The old admin-typed password routes are gone.
    expect((await call(token("org_admin"), "/api/staff/users", { method: "POST", body: JSON.stringify({ email: "x@example.test", password: "TypedByAdmin123", displayName: "X", role: "researcher" }) })).status).toBe(404);
    expect((await call(token("org_admin"), "/api/admin/users/user-peer/reset-password", { method: "POST", body: JSON.stringify({ password: "TypedByAdmin123" }) })).status).toBe(404);
    expect((await call(token("org_admin"), "/api/admin/users/user-peer", { method: "PATCH", body: JSON.stringify({ role: "admin" }) })).status).toBe(400);
  });

  it("ends staff sessions after 30 minutes idle or 12 hours total", async () => {
    const realNow = Date.now();
    state.sessions[token("navigator")].last_seen_at = realNow - 31 * 60 * 1000;
    expect((await call(token("navigator"), "/api/auth/me")).status).toBe(401);
    state.sessions[token("peer")].created_at = realNow - 12 * 60 * 60 * 1000 - 1000;
    expect((await call(token("peer"), "/api/auth/me")).status).toBe(401);
    expect((await call(token("outreach"), "/api/auth/me")).status).toBe(200);
  });

  it("locks an account for 15 minutes after 5 failed sign-ins", async () => {
    const { hashPassword } = await import("./authUtils");
    state.usersById["user-lock"] = { id: "user-lock", email: "lock@example.test", display_name: "Lock", password_hash: hashPassword("RightPassword123"), role: "client", specialist_role: null, is_active: 1, failed_login_count: 0, locked_until: null };
    const login = (password: string) => call(null, "/api/auth/login", { method: "POST", body: JSON.stringify({ email: "lock@example.test", password }) });
    for (let attempt = 0; attempt < 5; attempt += 1) expect((await login("WrongPassword123")).status).toBe(401);
    const locked = await login("RightPassword123");
    expect(locked.status).toBe(423);
    expect(state.usersById["user-lock"].locked_until - Date.now()).toBeGreaterThan(14 * 60 * 1000);
  });

  it("sends a staff password sign-in to MFA instead of opening a session", async () => {
    const { hashPassword } = await import("./authUtils");
    state.usersById["user-navigator"].password_hash = hashPassword("NavigatorPass123");
    const response = await call(null, "/api/auth/login", { method: "POST", body: JSON.stringify({ email: "navigator@example.test", password: "NavigatorPass123" }) });
    expect(response.status).toBe(200);
    expect(await json(response)).toMatchObject({ mfaEnrollmentRequired: true });
    const created = state.executed.find((entry) => entry.sql.startsWith("INSERT INTO app_sessions"))!;
    expect(created.params[5]).toBeNull(); // mfa_verified_at
    expect(Number(created.params[2]) - Number(created.params[3])).toBe(12 * 60 * 60 * 1000); // 12 h absolute
  });

  describe("SUPER_ADMIN_EMAILS owner access", () => {
    const DEFAULT_AGENCY = "00000000-0000-4000-8000-000000000001";
    const owner = "owner@example.test";
    const signIn = (email: string, password: string) => call(null, "/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
    beforeEach(() => { process.env.SUPER_ADMIN_EMAILS = ` Someone@Example.test, ${owner.toUpperCase()} `; });
    afterEach(() => { delete process.env.SUPER_ADMIN_EMAILS; });

    it("makes an allowlisted account a full-access admin at sign-in, audited, with MFA still required", async () => {
      const { hashPassword } = await import("./authUtils");
      state.usersById["user-owner"] = { id: "user-owner", email: owner, display_name: "Owner", password_hash: hashPassword("OwnerPassword123"), role: "client", specialist_role: null, is_active: 1, failed_login_count: 0, locked_until: null };
      const response = await signIn(owner, "OwnerPassword123");
      expect(response.status).toBe(200);
      const body = await json(response);
      expect(body).toMatchObject({ mfaEnrollmentRequired: true, user: { role: "admin" } });
      expect(state.usersById["user-owner"]).toMatchObject({ role: "admin", specialist_role: null });
      expect(state.memberships["user-owner"]).toMatchObject({ agency_id: DEFAULT_AGENCY, role: "org_admin", team: null });
      expect(state.executed.filter((entry) => entry.sql.startsWith("INSERT INTO admin_audit_log") && entry.params.includes("SUPER_ADMIN_GRANTED"))).toHaveLength(1);
      // A staff session that has not passed MFA yet: staff routes stay closed until enrollment.
      const created = state.executed.find((entry) => entry.sql.startsWith("INSERT INTO app_sessions"))!;
      expect(created.params[5]).toBeNull();
      expect(created.params[6]).toBe(true);
      const sessionId = String(created.params[0]);
      expect((await call(sessionId, "/api/admin/users")).status).toBe(403);
      // Every org-admin capability is reported once MFA is done; here it is the staff block on /me.
      const me = await json(await call(sessionId, "/api/auth/me"));
      expect(me.staff).toMatchObject({ role: "org_admin", agencyId: DEFAULT_AGENCY });
      expect(me.staff.capabilities).toContain("admin.manage");
      expect(JSON.stringify(state.executed)).not.toContain("OwnerPassword123");

      // Idempotent: a second sign-in writes no new grant and no new audit row.
      state.executed.length = 0;
      expect((await signIn(owner, "OwnerPassword123")).status).toBe(200);
      expect(state.executed.some((entry) => entry.sql.startsWith("UPDATE app_users SET role = 'admin'") || entry.sql.includes("'org_admin'") || entry.params.includes("SUPER_ADMIN_GRANTED"))).toBe(false);
    });

    it("repairs a demoted membership and leaves accounts that are not listed alone", async () => {
      const { hashPassword } = await import("./authUtils");
      state.usersById["user-owner"] = { id: "user-owner", email: owner, display_name: "Owner", password_hash: hashPassword("OwnerPassword123"), role: "researcher", specialist_role: "care_coordinator", is_active: 1, failed_login_count: 0, locked_until: null };
      state.memberships["user-owner"] = { id: "membership-owner", agency_id: DEFAULT_AGENCY, role: "navigator", team: "care_coordinator", is_active: 0 };
      expect((await signIn(owner, "OwnerPassword123")).status).toBe(200);
      expect(state.memberships["user-owner"]).toMatchObject({ id: "membership-owner", role: "org_admin", team: null, is_active: 1 });

      state.usersById["user-client"] = { id: "user-client", email: "client@example.test", display_name: "Client", password_hash: hashPassword("ClientPassword123"), role: "client", specialist_role: null, is_active: 1, failed_login_count: 0, locked_until: null };
      const client = await json(await signIn("client@example.test", "ClientPassword123"));
      expect(client.user.role).toBe("client");
      expect(state.usersById["user-client"].role).toBe("client");
      expect(state.memberships["user-client"]).toBeUndefined();
    });

    it("never grants on a wrong password or to a deactivated account", async () => {
      const { hashPassword } = await import("./authUtils");
      state.usersById["user-owner"] = { id: "user-owner", email: owner, display_name: "Owner", password_hash: hashPassword("OwnerPassword123"), role: "client", specialist_role: null, is_active: 1, failed_login_count: 0, locked_until: null };
      expect((await signIn(owner, "WrongPassword123")).status).toBe(401);
      expect(state.usersById["user-owner"].role).toBe("client");
      state.usersById["user-owner"].is_active = 0;
      expect((await signIn(owner, "OwnerPassword123")).status).toBe(401);
      expect(state.usersById["user-owner"].role).toBe("client");
      expect(state.memberships["user-owner"]).toBeUndefined();
    });

    it("shows the normal Admin sign-in instead of token-gated first-admin setup", async () => {
      expect(await json(await call(null, "/api/setup/status"))).toMatchObject({ needsAdminSetup: false });
      delete process.env.SUPER_ADMIN_EMAILS;
      expect(await json(await call(null, "/api/setup/status"))).toMatchObject({ needsAdminSetup: true });
    });
  });

  it("locks first-admin setup behind ADMIN_BOOTSTRAP_TOKEN", async () => {
    const body = JSON.stringify({ displayName: "First Admin", email: "first@example.test", password: "FirstAdminPass123" });
    const locked = await call(null, "/api/setup/admin", { method: "POST", body });
    expect(locked.status).toBe(403);
    expect((await json(locked)).code).toBe("setup_token_required");
    process.env.ADMIN_BOOTSTRAP_TOKEN = "bootstrap-token-0123456789-0123456789-abc";
    expect((await call(null, "/api/setup/admin", { method: "POST", body, headers: { "x-setup-token": "wrong" } })).status).toBe(403);
    const created = await call(null, "/api/setup/admin", { method: "POST", body, headers: { "x-setup-token": "bootstrap-token-0123456789-0123456789-abc" } });
    expect(created.status).toBe(201);
    expect(await json(created)).toMatchObject({ mfaEnrollmentRequired: true });
    expect(state.executed.some((entry) => entry.sql.startsWith("INSERT INTO staff_memberships") && entry.sql.includes("'org_admin'"))).toBe(true);
    expect(JSON.stringify(state.executed)).not.toContain("FirstAdminPass123");
    delete process.env.ADMIN_BOOTSTRAP_TOKEN;
  });

  it("rejects a brand colour under 4.5:1 with the ratio", async () => {
    const response = await call(token("org_admin"), "/api/admin/global-settings", { method: "PATCH", body: JSON.stringify({ settings: { brandColor: "#159d92" } }) });
    expect(response.status).toBe(400);
    const body = await json(response);
    expect(body.error).toMatch(/3\.3\d:1/);
    expect(body.ratio).toBeLessThan(4.5);
  });

  it("break-glass needs a reason, expires in an hour, is audited, and notifies supervisors", async () => {
    expect((await call(token("org_admin"), "/api/staff/break-glass", { method: "POST", body: JSON.stringify({ caseId: "case-1", reason: "short" }) })).status).toBe(400);
    expect((await call(token("supervisor"), "/api/staff/break-glass", { method: "POST", body: JSON.stringify({ caseId: "case-1", reason: "Client safety check requested by county" }) })).status).toBe(403);
    expect((await call(token("org_admin"), "/api/staff/break-glass", { method: "POST", body: JSON.stringify({ caseId: "case-1", reason: "Call me at 209-555-0199 about this" }) })).status).toBe(400);
    const opened = await call(token("org_admin"), "/api/staff/break-glass", { method: "POST", body: JSON.stringify({ caseId: "case-1", reason: "Client safety check requested by county" }) });
    expect(opened.status).toBe(201);
    const body = await json(opened);
    expect(body.expiresAt - Date.now()).toBeGreaterThan(59 * 60 * 1000);
    expect(body.expiresAt - Date.now()).toBeLessThanOrEqual(60 * 60 * 1000);
    expect(body.notifiedSupervisors).toBe(1);
    expect(state.executed.some((entry) => entry.sql.startsWith("INSERT INTO admin_audit_log") && entry.params.includes("BREAK_GLASS_OPENED"))).toBe(true);
    expect(state.executed.some((entry) => entry.sql.startsWith("INSERT INTO staff_notifications") && entry.params.includes("user-supervisor"))).toBe(true);
  });
});
