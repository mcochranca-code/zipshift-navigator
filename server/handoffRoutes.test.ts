import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { STAFF_ROLES, can, legacyAccountFor, type StaffRole } from "../shared/permissions";

/**
 * PR 3 acceptance tests over HTTP against the real Express app, with an
 * in-memory stand-in for MySQL that understands the handoff tables well enough
 * to run the state machine end to end.
 */
type Row = Record<string, any>;
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  executed: [] as Array<{ sql: string; params: unknown[] }>,
  sessions: {} as Record<string, Row>,
  usersById: {} as Record<string, Row>,
  memberships: {} as Record<string, Row>,
}));

const AGENCY_A = "agency-a";
const PARTNER = "agency-partner";
const OFF_PLATFORM = "agency-off";
const OTHER_PARTNER = "agency-partner-2";
const AGENCIES: Row[] = [
  { id: AGENCY_A, name: "Program Agency", agency_type: "program", dsa_status: "none", ack_mode: "on_platform", is_active: 1 },
  { id: PARTNER, name: "Partner Agency", agency_type: "partner", dsa_status: "signed", ack_mode: "on_platform", is_active: 1 },
  { id: OFF_PLATFORM, name: "Off Platform Shelter", agency_type: "partner", dsa_status: "none", ack_mode: "link", is_active: 1 },
  { id: OTHER_PARTNER, name: "Other Partner", agency_type: "partner", dsa_status: "none", ack_mode: "on_platform", is_active: 1 },
];
const CASE_NUMBER = "CASE-2026-00AB12";

const table = (name: string) => (db.tables[name] ??= []);
const norm = (sql: string) => sql.replace(/\s+/g, " ").trim();

function splitTop(text: string) {
  const parts: string[] = [];
  let depth = 0; let quote = false; let current = "";
  for (const char of text) {
    if (char === "'") quote = !quote;
    if (!quote && char === "(") depth += 1;
    if (!quote && char === ")") depth -= 1;
    if (!quote && depth === 0 && char === ",") { parts.push(current.trim()); current = ""; continue; }
    current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}
function literal(token: string) {
  if (token === "NULL") return null;
  if (token === "TRUE") return true;
  if (token === "FALSE") return false;
  if (/^'.*'$/.test(token)) return token.slice(1, -1);
  if (/^-?\d+$/.test(token)) return Number(token);
  return token;
}

function insert(text: string, params: unknown[]) {
  const match = /^INSERT INTO (\w+) \(([^)]+)\) VALUES \((.+)\)$/.exec(text);
  if (!match) return 1;
  const columns = match[2].split(",").map((column) => column.trim());
  const values = splitTop(match[3]);
  let index = 0;
  const row: Row = {};
  columns.forEach((column, position) => { row[column] = values[position] === "?" ? params[index++] : literal(values[position]); });
  if (match[1] === "handoff_events" && row.idempotency_key && table("handoff_events").some((event) => event.handoff_id === row.handoff_id && event.idempotency_key === row.idempotency_key)) {
    throw Object.assign(new Error("duplicate"), { code: "ER_DUP_ENTRY" });
  }
  table(match[1]).push(row);
  return 1;
}

function update(text: string, params: unknown[]) {
  const match = /^UPDATE (\w+) SET (.+) WHERE (.+)$/.exec(text);
  if (!match) return 1;
  let index = 0;
  const sets = splitTop(match[2]).map((assignment) => {
    const [column, expression] = assignment.split(/ = (.+)/);
    if (expression === "?") return { column, value: params[index++], increment: false };
    if (/^\w+ \+ 1$/.test(expression)) return { column, value: null, increment: true };
    return { column, value: literal(expression), increment: false };
  });
  const conditions = match[3].split(" AND ").map((condition) => {
    let found: RegExpExecArray | null;
    if ((found = /^(\w+) IS NULL$/.exec(condition))) return (row: Row) => row[found![1]] === null || row[found![1]] === undefined;
    if ((found = /^(\w+) = \?$/.exec(condition))) { const value = params[index++]; const column = found[1]; return (row: Row) => row[column] === value; }
    if ((found = /^(\w+) = '([^']*)'$/.exec(condition))) { const value = found[2]; const column = found[1]; return (row: Row) => row[column] === value; }
    if ((found = /^(\w+) > \?$/.exec(condition))) { const value = Number(params[index++]); const column = found[1]; return (row: Row) => Number(row[column]) > value; }
    return () => true;
  });
  let affected = 0;
  for (const row of table(match[1])) {
    if (!conditions.every((check) => check(row))) continue;
    for (const set of sets) row[set.column] = set.increment ? Number(row[set.column] || 0) + 1 : set.value;
    affected += 1;
  }
  return affected;
}

function joinedHandoff(handoff: Row): Row {
  const kase = table("referral_cases").find((item) => item.id === handoff.case_id) || {};
  const from = AGENCIES.find((agency) => agency.id === handoff.from_agency_id);
  const to = AGENCIES.find((agency) => agency.id === handoff.to_agency_id);
  return {
    ...handoff, case_number: kase.case_number, contact_preference: kase.contact_preference, intake_json: kase.intake_json, case_created_at: kase.created_at, case_housing_status: null, case_sdoh_consent: 0,
    from_agency_name: from?.name ?? null, to_agency_name: to?.name ?? null, to_agency_type: to?.agency_type ?? null, to_dsa_status: to?.dsa_status ?? null, to_ack_mode: to?.ack_mode ?? null,
  };
}

function scopedCase(text: string, params: unknown[]) {
  const kase = table("referral_cases").find((item) => item.id === params[0]);
  if (!kase) return [];
  if (text.includes("c.assigned_to = ?")) return kase.assigned_to === params[1] ? [kase] : [];
  if (text.includes("c.agency_id = ?")) return kase.agency_id === params[1] ? [kase] : [];
  if (text.includes("scope_nh.to_agency_id = ?")) return table("handoffs").some((handoff) => handoff.case_id === kase.id && handoff.to_agency_id === params[2] && handoff.state !== "draft") ? [kase] : [];
  return [];
}

function fakeQuery(sql: string, params: unknown[]): Row[] {
  const text = norm(sql);
  if (text.startsWith("SELECT id, agency_id, role, team FROM staff_memberships WHERE user_id = ?")) return db.memberships[String(params[0])] ? [db.memberships[String(params[0])]] : [];
  if (text.includes("FROM referral_cases c WHERE c.id = ? AND")) return scopedCase(text, params);
  if (text.startsWith("SELECT id, name, agency_type, dsa_status, ack_mode FROM agencies WHERE id = ?")) return AGENCIES.filter((agency) => agency.id === params[0]);
  if (text.startsWith("SELECT id, provider_id, service_category, priority FROM referral_cases WHERE id = ?")) return table("referral_cases").filter((item) => item.id === params[0]);
  if (text.startsWith("SELECT COUNT(*) AS count FROM handoffs WHERE case_id = ?")) return [{ count: table("handoffs").filter((item) => item.case_id === params[0]).length }];
  if (text.includes("FROM handoff_ack_links l JOIN handoffs h")) {
    const link = table("handoff_ack_links").find((item) => item.token_hash === params[0]);
    const handoff = link && table("handoffs").find((item) => item.id === link.handoff_id);
    return link && handoff ? [{ link_id: link.id, link_expires_at: link.expires_at, link_used_at: link.used_at ?? null, link_revoked_at: link.revoked_at ?? null, ...joinedHandoff(handoff) }] : [];
  }
  if (text.includes("FROM handoffs h JOIN referral_cases c ON c.id = h.case_id LEFT JOIN agencies fa") && text.includes("WHERE h.id = ?")) return table("handoffs").filter((item) => item.id === params[0]).map(joinedHandoff);
  if (text.includes("FROM handoffs h JOIN referral_cases c ON c.id = h.case_id LEFT JOIN agencies fa") && text.includes("WHERE h.case_id = ? AND h.state = 'accepted'")) return table("handoffs").filter((item) => item.case_id === params[0] && item.state === "accepted").map(joinedHandoff);
  if (text.includes("FROM handoffs h JOIN referral_cases c ON c.id = h.case_id LEFT JOIN agencies fa") && text.includes("WHERE h.case_id = ?")) return table("handoffs").filter((item) => item.case_id === params[0]).map(joinedHandoff);
  if (text.includes("FROM handoffs h JOIN referral_cases c ON c.id = h.case_id LEFT JOIN agencies fa") && text.includes("WHERE h.to_agency_id = ?")) return table("handoffs").filter((item) => item.to_agency_id === params[0] && ["sent", "received"].includes(item.state)).map(joinedHandoff);
  if (text.startsWith("SELECT id FROM handoff_events WHERE handoff_id = ? AND idempotency_key = ?")) return table("handoff_events").filter((item) => item.handoff_id === params[0] && item.idempotency_key === params[1]);
  if (text.startsWith("SELECT from_state, to_state")) return table("handoff_events").filter((item) => item.handoff_id === params[0]);
  if (text.startsWith("SELECT id, kind FROM work_items")) return table("work_items").filter((item) => item.source_id === params[0] && item.state === "open");
  if (text.startsWith("SELECT id FROM work_items WHERE source_type = 'handoff' AND source_id = ?")) return table("work_items").filter((item) => item.source_id === params[0] && item.state === "open" && item.kind !== "directory_report" && item.due_at !== null && Number(item.due_at) < Number(params[1]));
  if (text.startsWith("SELECT status, access_outcome, updated_at FROM referral_cases WHERE case_number = ?")) return table("referral_cases").filter((item) => item.case_number === params[0]);
  if (text.startsWith("SELECT id, created_at, housing_status, sdoh_consent FROM referral_cases WHERE id = ? AND client_id = ?")) return table("referral_cases").filter((item) => item.id === params[0] && item.client_id === params[1]);
  return [];
}

function fakeExecute(sql: string, params: unknown[]) {
  const text = norm(sql);
  db.executed.push({ sql: text, params });
  let affectedRows = 1;
  if (text.startsWith("INSERT INTO")) affectedRows = insert(text, params);
  else if (text.startsWith("UPDATE")) affectedRows = update(text, params);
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
      const session = db.sessions[id];
      const user = session && db.usersById[session.user_id];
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

function seed() {
  for (const key of Object.keys(db.tables)) delete db.tables[key];
  db.executed.length = 0;
  for (const store of [db.sessions, db.usersById, db.memberships]) for (const key of Object.keys(store)) delete store[key];
  const timestamp = Date.now();
  for (const role of STAFF_ROLES) {
    const userId = `user-${role}`;
    const team = (TEAM[role] ?? null) as any;
    const account = legacyAccountFor(role, team);
    db.usersById[userId] = { id: userId, email: `${role}@example.test`, display_name: `Staff ${role}`, role: account.role, specialist_role: account.specialistRole, is_active: 1, failed_login_count: 0, locked_until: null };
    db.memberships[userId] = { id: `membership-${role}`, agency_id: role === "partner_intake" ? PARTNER : AGENCY_A, role, team };
    db.sessions[token(role)] = { id: token(role), user_id: userId, expires_at: timestamp + 3_600_000, created_at: timestamp, last_seen_at: timestamp, mfa_verified_at: timestamp };
  }
  // A second partner agency's intake worker, for the 404 checks.
  db.usersById["user-partner-2"] = { ...db.usersById["user-partner_intake"], id: "user-partner-2", email: "p2@example.test" };
  db.memberships["user-partner-2"] = { id: "membership-p2", agency_id: OTHER_PARTNER, role: "partner_intake", team: null };
  db.sessions["partner2-token"] = { ...db.sessions[token("partner_intake")], id: "partner2-token", user_id: "user-partner-2" };
  db.usersById["user-client"] = { id: "user-client", email: "client@example.test", display_name: "Client", role: "client", specialist_role: null, is_active: 1, failed_login_count: 0, locked_until: null };
  db.sessions["client-token"] = { id: "client-token", user_id: "user-client", expires_at: timestamp + 3_600_000, created_at: timestamp, last_seen_at: timestamp, mfa_verified_at: null };
  table("referral_cases").push(
    { id: "case-1", case_number: CASE_NUMBER, client_id: "user-client", agency_id: AGENCY_A, assigned_to: "user-navigator", status: "new", access_outcome: null, connected_at: null, created_at: timestamp - 86_400_000, updated_at: timestamp - 86_400_000, provider_id: null, service_category: "Housing", priority: "standard", contact_preference: "call", intake_json: JSON.stringify({ name: "Pat Example", phone: "209-555-0100" }), housing_status: null, sdoh_consent: 0 },
    { id: "case-2", case_number: "CASE-2026-00CD34", client_id: null, agency_id: AGENCY_A, assigned_to: "user-peer", status: "new", access_outcome: null, created_at: timestamp - 86_400_000, updated_at: timestamp, provider_id: null, service_category: "Food", priority: "standard", contact_preference: null, intake_json: "{}", housing_status: null, sdoh_consent: 0 },
  );
}

describe("PR 3: handoff state machine over HTTP", () => {
  let server: Server;
  let baseUrl = "";
  const saved = { DATABASE_URL: process.env.DATABASE_URL, RESEARCH_PSEUDONYM_SECRET: process.env.RESEARCH_PSEUDONYM_SECRET, DB_AUTO_MIGRATE: process.env.DB_AUTO_MIGRATE, MFA_ENCRYPTION_KEY: process.env.MFA_ENCRYPTION_KEY };
  const call = (sessionToken: string | null, route: string, init: RequestInit = {}) => fetch(`${baseUrl}${route}`, { ...init, headers: { "content-type": "application/json", ...(sessionToken ? { "x-session-id": sessionToken } : {}), ...(init.headers || {}) } });
  const post = (sessionToken: string | null, route: string, body: unknown) => call(sessionToken, route, { method: "POST", body: JSON.stringify(body) });
  const json = async (response: Response) => { const text = await response.text(); try { return text ? JSON.parse(text) : {}; } catch { return { raw: text }; } };
  const handoff = (id: string) => table("handoffs").find((item) => item.id === id)!;
  const create = async (toAgencyId: string, extra: Row = {}) => {
    const response = await post(token("navigator"), "/api/staff/cases/case-1/handoffs", { type: "warm", toAgencyId, nextStep: "call_provider", ...extra });
    expect(response.status).toBe(201);
    return (await json(response)).handoff.id as string;
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = "mysql://test@127.0.0.1:3306/zipshift_test";
    process.env.RESEARCH_PSEUDONYM_SECRET = "test-research-pseudonym-secret-0123456789";
    process.env.DB_AUTO_MIGRATE = "0";
    process.env.MFA_ENCRYPTION_KEY = "test-mfa-encryption-key-0123456789-abcdef";
    const { createZipShiftApp } = await import("./index");
    server = createServer(await createZipShiftApp({ serveStatic: false }));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not bind.");
    baseUrl = `http://127.0.0.1:${address.port}`;
  }, 60_000);
  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const [name, value] of Object.entries(saved)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  });
  beforeEach(() => seed());
  afterEach(() => { vi.restoreAllMocks(); });

  it("creates and sends a handoff with an append-only event per step and owned work items", async () => {
    const id = await create(PARTNER);
    const row = handoff(id);
    expect(row).toMatchObject({ state: "sent", from_agency_id: AGENCY_A, to_agency_id: PARTNER, loop_tracking: true, research_code: "warm" });
    expect(row.sent_at).toBeGreaterThan(0);
    expect(table("handoff_events").filter((event) => event.handoff_id === id).map((event) => event.to_state)).toEqual(["draft", "sent"]);
    expect(table("handoff_events").every((event) => event.actor_kind && event.build_id !== undefined)).toBe(true);
    const items = table("work_items").filter((item) => item.source_id === id);
    expect(items.map((item) => item.kind).sort()).toEqual(["acknowledge", "closure_prompt"]);
    expect(items.find((item) => item.kind === "acknowledge")).toMatchObject({ owner_agency_id: PARTNER, owner_user_id: null });
    expect(JSON.stringify(table("handoffs"))).not.toContain("Pat Example");
  });

  it("decline without a reason is 400; each timestamp is set once; a repeat step is refused", async () => {
    const id = await create(PARTNER);
    expect((await post(token("partner_intake"), `/api/staff/handoffs/${id}/transitions`, { to: "declined" })).status).toBe(400);
    const declined = await post(token("partner_intake"), `/api/staff/handoffs/${id}/transitions`, { to: "declined", reason: "capacity" });
    expect(declined.status).toBe(201);
    const row = handoff(id);
    expect(row).toMatchObject({ state: "declined", decline_reason: "capacity" });
    const { received_at, declined_at } = row;
    expect(received_at).toBeGreaterThan(0);
    expect(declined_at).toBeGreaterThan(0);
    // Every UPDATE that sets a state's timestamp also requires it to be empty.
    for (const entry of db.executed.filter((item) => item.sql.startsWith("UPDATE handoffs SET"))) expect(entry.sql).toMatch(/AND \w+_at IS NULL$/);
    expect((await post(token("partner_intake"), `/api/staff/handoffs/${id}/transitions`, { to: "declined", reason: "other" })).status).toBe(409);
    expect((await post(token("partner_intake"), `/api/staff/handoffs/${id}/transitions`, { to: "received" })).status).toBe(409);
    expect(handoff(id)).toMatchObject({ received_at, declined_at, decline_reason: "capacity" });
    // The ledger gets not_connected with the mapped barrier; the sender then owns closure.
    expect(table("referral_access_outcomes").at(-1)).toMatchObject({ case_id: "case-1", outcome: "not_connected", barriers_json: JSON.stringify(["waitlist"]) });
    expect((await post(token("partner_intake"), `/api/staff/handoffs/${id}/transitions`, { to: "closed" })).status).toBe(403);
    expect((await post(token("navigator"), `/api/staff/handoffs/${id}/transitions`, { to: "closed" })).status).toBe(201);
    expect(handoff(id)).toMatchObject({ state: "closed", closed_from: "declined" });
  });

  it("the code lookup returns the mapped status and never the agency or the reason", async () => {
    const id = await create(PARTNER);
    const lookup = async () => json(await call(null, `/api/referrals/status/${CASE_NUMBER}`));
    expect((await lookup()).status).toBe("received");
    await post(token("partner_intake"), `/api/staff/handoffs/${id}/transitions`, { to: "received" });
    expect((await lookup()).status).toBe("in_progress");
    await post(token("partner_intake"), `/api/staff/handoffs/${id}/transitions`, { to: "declined", reason: "eligibility" });
    const shown = await lookup();
    expect(shown.status).toBe("outcome_recorded");
    expect(Object.keys(shown).sort()).toEqual(["lastUpdated", "status"]);
    expect(JSON.stringify(shown)).not.toMatch(/Partner|eligib|declin/i);
  });

  it("service_started writes connected with connected_at = service_started_at", async () => {
    const id = await create(PARTNER);
    expect((await post(token("partner_intake"), `/api/staff/handoffs/${id}/transitions`, { to: "accepted" })).status).toBe(201);
    expect(table("handoff_events").filter((event) => event.handoff_id === id).map((event) => event.to_state)).toEqual(["draft", "sent", "received", "accepted"]);
    const startedAt = Date.now() + 5;
    expect((await post(token("partner_intake"), `/api/staff/handoffs/${id}/transitions`, { to: "service_started", occurredAt: startedAt, idempotencyKey: "svc-start-0001" })).status).toBe(201);
    // Replaying the same idempotency key changes nothing.
    const replay = await post(token("partner_intake"), `/api/staff/handoffs/${id}/transitions`, { to: "service_started", occurredAt: startedAt, idempotencyKey: "svc-start-0001" });
    expect(replay.status).toBe(200);
    expect((await json(replay)).replayed).toBe(true);
    expect(handoff(id).service_started_at).toBe(startedAt);
    const ledger = table("referral_access_outcomes").filter((item) => item.case_id === "case-1");
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ outcome: "connected", connected_at: startedAt });
    expect(table("referral_cases").find((item) => item.id === "case-1")).toMatchObject({ access_outcome: "connected", connected_at: startedAt });
  });

  it("the client's own 'I got the help' records contact made on an accepted handoff", async () => {
    const id = await create(PARTNER);
    await post(token("partner_intake"), `/api/staff/handoffs/${id}/transitions`, { to: "accepted" });
    const response = await post("client-token", "/api/cases/case-1/outcome", { outcome: "connected" });
    expect(response.status).toBe(201);
    expect((await json(response)).handoffUpdated).toBe(true);
    expect(handoff(id).state).toBe("contact_made");
    expect(table("handoff_events").at(-1)).toMatchObject({ actor_kind: "client", confirmation: "client_report" });
  });

  it("ack link: single use, no client identifiers, expires in 7 days, audits the handoff not the token", async () => {
    const id = await create(OFF_PLATFORM);
    // An off-platform agency's acknowledgement is owned by the sender until the link is used.
    expect(table("work_items").find((item) => item.source_id === id && item.kind === "acknowledge")).toMatchObject({ owner_user_id: "user-navigator" });
    const issued = await post(token("navigator"), `/api/staff/handoffs/${id}/ack-link`, {});
    expect(issued.status).toBe(201);
    const { url, expiresAt } = await json(issued);
    const ackToken = new URL(url).searchParams.get("ack")!;
    expect(ackToken.length).toBeGreaterThanOrEqual(32);
    const stored = table("handoff_ack_links").find((link) => link.handoff_id === id)!;
    expect(stored.token_hash).toBe(createHash("sha256").update(ackToken).digest("hex"));
    expect(expiresAt - stored.created_at).toBe(7 * 24 * 60 * 60 * 1000);
    expect(JSON.stringify(db.executed)).not.toContain(ackToken);

    const viewed = await call(null, `/api/handoff-ack/${ackToken}`);
    expect(viewed.status).toBe(200);
    const body = await json(viewed);
    expect(body.referral).toMatchObject({ referralCode: CASE_NUMBER, serviceRequested: "Housing", sendingAgency: "Program Agency" });
    expect(JSON.stringify(body)).not.toMatch(/Pat Example|209-555|case-1|user-|intake|contactPreference/);
    expect(JSON.stringify(body)).not.toContain(id);

    expect((await post(null, `/api/handoff-ack/${ackToken}`, { action: "decline" })).status).toBe(400);
    const accepted = await post(null, `/api/handoff-ack/${ackToken}`, { action: "accept" });
    expect(accepted.status).toBe(200);
    expect(handoff(id)).toMatchObject({ state: "accepted" });
    expect(table("handoff_events").filter((event) => event.handoff_id === id).slice(-2).map((event) => [event.to_state, event.actor_kind, event.actor_user_id])).toEqual([["received", "ack_link", null], ["accepted", "ack_link", null]]);
    // Single use.
    expect((await post(null, `/api/handoff-ack/${ackToken}`, { action: "acknowledge" })).status).toBe(410);
    expect((await call(null, `/api/handoff-ack/${ackToken}`)).status).toBe(410);
    // Audit rows name the handoff, never the token.
    const audits = db.executed.filter((entry) => entry.sql.startsWith("INSERT INTO access_audit") && String(entry.params[4]).startsWith("HANDOFF_ACK_LINK"));
    expect(audits.map((entry) => entry.params[4])).toEqual(expect.arrayContaining(["HANDOFF_ACK_LINK_ISSUED", "HANDOFF_ACK_LINK_VIEWED", "HANDOFF_ACK_LINK_USED", "HANDOFF_ACK_LINK_REFUSED"]));
    for (const entry of audits) expect(entry.params[6]).toBe(id);
    expect(JSON.stringify(db.executed.filter((entry) => entry.sql.startsWith("INSERT INTO access_audit")))).not.toContain(ackToken);
  });

  it("ack link expires after 7 days, and an unknown token is 404", async () => {
    const id = await create(OFF_PLATFORM);
    const { url, expiresAt } = await json(await post(token("navigator"), `/api/staff/handoffs/${id}/ack-link`, {}));
    const ackToken = new URL(url).searchParams.get("ack")!;
    expect((await call(null, `/api/handoff-ack/${"x".repeat(43)}`)).status).toBe(404);
    vi.spyOn(Date, "now").mockReturnValue(expiresAt + 1000);
    expect((await call(null, `/api/handoff-ack/${ackToken}`)).status).toBe(410);
    expect((await post(null, `/api/handoff-ack/${ackToken}`, { action: "acknowledge" })).status).toBe(410);
    expect(handoff(id).state).toBe("sent");
    // An on-platform agency does not get a link.
    vi.restoreAllMocks();
    const onPlatform = await create(PARTNER);
    expect((await post(token("navigator"), `/api/staff/handoffs/${onPlatform}/ack-link`, {})).status).toBe(409);
  });

  it("partner intake gets 404 for every handoff not addressed to its agency", async () => {
    const offId = await create(OFF_PLATFORM);
    const partnerId = await create(PARTNER);
    for (const tokenName of [token("partner_intake"), "partner2-token"]) {
      const target = tokenName === "partner2-token" ? partnerId : offId;
      expect((await call(tokenName, `/api/staff/handoffs/${target}`)).status, tokenName).toBe(404);
      expect((await call(tokenName, `/api/staff/handoffs/${target}/packet`)).status).toBe(404);
      expect((await post(tokenName, `/api/staff/handoffs/${target}/transitions`, { to: "received" })).status).toBe(404);
    }
    expect((await call(token("partner_intake"), "/api/staff/cases/case-2/handoffs")).status).toBe(404);
    // Its own handoff: visible, and the packet has no identifiers without consent.
    expect((await call(token("partner_intake"), `/api/staff/handoffs/${partnerId}`)).status).toBe(200);
    const packet = await json(await call(token("partner_intake"), `/api/staff/handoffs/${partnerId}/packet`));
    expect(packet.packet).toMatchObject({ referralCode: CASE_NUMBER, identifiers: null, identifiersIncluded: false });
    expect(JSON.stringify(packet)).not.toMatch(/Pat Example|209-555/);
    // The case list shows partner intake only its own agency's handoff; the incoming queue too.
    const list = await json(await call(token("partner_intake"), "/api/staff/cases/case-1/handoffs"));
    expect(list.handoffs.map((item: Row) => item.id)).toEqual([partnerId]);
    expect(list.handoffs[0].coding.reliabilityStatus).toBe("provisional");
    const incoming = await json(await call(token("partner_intake"), "/api/staff/handoffs/incoming"));
    expect(incoming.handoffs.map((item: Row) => item.id)).toEqual([partnerId]);
  });

  it("role × route: each new route admits exactly the roles its capabilities give", async () => {
    const id = await create(PARTNER);
    const ROUTES: Array<[string, string, string[]]> = [
      ["GET", "/api/staff/cases/case-1/handoffs", ["case.view"]],
      ["POST", "/api/staff/cases/case-1/handoffs", ["handoff.create"]],
      ["GET", `/api/staff/handoffs/${id}`, ["case.view", "handoff.respond"]],
      ["POST", `/api/staff/handoffs/${id}/transitions`, ["handoff.create", "handoff.respond", "outcome.record"]],
      ["GET", `/api/staff/handoffs/${id}/packet`, ["case.view", "handoff.respond"]],
      ["GET", `/api/staff/handoffs/${id}/try-next`, ["handoff.create"]],
      ["POST", `/api/staff/handoffs/${id}/ack-link`, ["handoff.create"]],
      ["GET", "/api/staff/work-items", ["case.view", "team.view"]],
      ["GET", "/api/research/handoff-closure", ["reports.aggregate"]],
      ["GET", "/api/research/handoff-closure.csv", ["reports.aggregate"]],
    ];
    const mismatches: string[] = [];
    for (const [method, route, capabilities] of ROUTES) {
      for (const role of STAFF_ROLES) {
        const response = await call(token(role), route, { method, body: method === "GET" ? undefined : "{}" });
        const allowed = capabilities.some((capability) => can(role, capability as never));
        if (allowed === (response.status === 403)) mismatches.push(`${role} ${method} ${route}: ${response.status}`);
      }
    }
    expect(mismatches).toEqual([]);
    // Signed out: refused.
    expect((await call(null, `/api/staff/handoffs/${id}`)).status).toBe(401);
  });

  it("the CA-510 closure report is suppressed and labelled provisional, with the HHAP proxy as context", async () => {
    await create(PARTNER);
    const report = await json(await call(token("researcher"), "/api/research/handoff-closure?from=2026-01&to=2026-12"));
    expect(report.report.reliabilityStatus).toBe("provisional");
    expect(report.report.context.label).toMatch(/not a referral rate/i);
    expect(report.report.minimumCellSize).toBe(11);
    expect(JSON.stringify(report)).not.toMatch(/case-1|CASE-2026|Pat Example/);
    const csv = await call(token("researcher"), "/api/research/handoff-closure.csv?from=2026-01&to=2026-12");
    expect(csv.status).toBe(200);
    expect(csv.headers.get("content-type")).toMatch(/text\/csv/);
  });
});
