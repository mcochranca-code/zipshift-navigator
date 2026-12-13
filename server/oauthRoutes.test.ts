import { createServer, type Server } from "node:http";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Client sign-in with Google and Microsoft, over HTTP against the real Express app with an
 * in-memory stand-in for MySQL. The provider's token endpoint and signing keys are replaced
 * through oauthRuntime, so no request leaves the test.
 */
type Row = Record<string, any>;
const state = vi.hoisted(() => ({
  executed: [] as Array<{ sql: string; params: unknown[] }>,
  users: {} as Record<string, Row>,
  memberships: {} as Record<string, Row>,
  identities: [] as Row[],
  loginStates: {} as Record<string, Row>,
  sessions: {} as Record<string, Row>,
  audits: [] as Row[],
}));

function fakeQuery(sql: string, params: unknown[]): Row[] {
  const text = sql.replace(/\s+/g, " ");
  if (text.startsWith("SELECT provider, code_verifier, nonce, expires_at, used_at FROM oauth_login_states")) {
    const row = state.loginStates[String(params[0])];
    return row ? [row] : [];
  }
  if (text.startsWith("SELECT user_id FROM user_oauth_identities WHERE provider = ? AND provider_subject = ?")) return state.identities.filter((row) => row.provider === params[0] && row.provider_subject === params[1]);
  if (text.includes("FROM app_users u WHERE u.id = ?") || text.includes("FROM app_users u WHERE u.email = ?")) {
    const byId = text.includes("u.id = ?");
    const user = Object.values(state.users).find((row) => (byId ? row.id : row.email) === params[0]);
    return user ? [{ ...user, staff_membership_count: state.memberships[user.id] ? 1 : 0 }] : [];
  }
  return [];
}

function fakeExecute(sql: string, params: unknown[]) {
  const text = sql.replace(/\s+/g, " ");
  state.executed.push({ sql: text, params });
  let affectedRows = 1;
  if (text.startsWith("INSERT INTO oauth_login_states")) {
    const [state_hash, provider, code_verifier, nonce, created_at, expires_at] = params as any[];
    state.loginStates[state_hash] = { state_hash, provider, code_verifier, nonce, created_at, expires_at, used_at: null };
  } else if (text.startsWith("UPDATE oauth_login_states SET used_at = ?")) {
    const row = state.loginStates[String(params[1])];
    if (row && row.used_at === null) row.used_at = params[0]; else affectedRows = 0;
  } else if (text.startsWith("INSERT INTO user_oauth_identities")) {
    const [id, user_id, provider, provider_subject, email] = params as any[];
    if (state.identities.some((row) => row.provider === provider && row.provider_subject === provider_subject)) throw Object.assign(new Error("dup"), { code: "ER_DUP_ENTRY" });
    state.identities.push({ id, user_id, provider, provider_subject, email });
  } else if (text.startsWith("INSERT INTO app_users")) {
    const [id, email, display_name, password_hash] = params as any[];
    state.users[id] = { id, email, display_name, password_hash, role: "client", is_active: 1, locked_until: null };
  } else if (text.startsWith("INSERT INTO app_sessions")) {
    const [id, user_id, expires_at, created_at] = params as any[];
    state.sessions[id] = { id, user_id, expires_at, created_at };
  } else if (text.startsWith("INSERT INTO access_audit")) {
    state.audits.push({ action: params[4], actorUserId: params[1], targetId: params[6], details: JSON.parse(String(params[10])) });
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
    getSession: async (id: string) => {
      const session = state.sessions[id];
      const user = session && state.users[session.user_id];
      return session && user ? { ...session, email: user.email, display_name: user.display_name, role: user.role, specialist_role: null } : null;
    },
    getActiveUserByEmail: async () => null,
  },
  clientProfileRepository: { getByUserId: async () => null },
  directoryRepository: { search: async () => [] },
}));

const BASE = "https://zipshift-navigator.vercel.app";
const OAUTH_ENV = {
  APP_BASE_URL: BASE,
  GOOGLE_OAUTH_CLIENT_ID: "google-client",
  GOOGLE_OAUTH_CLIENT_SECRET: "google-secret",
  MICROSOFT_OAUTH_CLIENT_ID: "ms-client",
  MICROSOFT_OAUTH_CLIENT_SECRET: "ms-secret",
};

describe("client sign-in with Google and Microsoft", () => {
  let server: Server;
  let baseUrl = "";
  let signingKey: CryptoKey;
  let runtime: typeof import("./oauth")["oauthRuntime"];
  const tokenRequests: URLSearchParams[] = [];
  let nextClaims: (nonce: string) => Record<string, unknown> = () => ({});
  const saved: Record<string, string | undefined> = {};
  const ENV_KEYS = ["DATABASE_URL", "RESEARCH_PSEUDONYM_SECRET", "DB_AUTO_MIGRATE", "MICROSOFT_OAUTH_TENANT", ...Object.keys(OAUTH_ENV)];

  beforeAll(async () => {
    for (const key of ENV_KEYS) saved[key] = process.env[key];
    process.env.DATABASE_URL = "mysql://test@127.0.0.1:3306/zipshift_test";
    process.env.RESEARCH_PSEUDONYM_SECRET = "test-research-pseudonym-secret-0123456789";
    process.env.DB_AUTO_MIGRATE = "0";
    delete process.env.MICROSOFT_OAUTH_TENANT;
    Object.assign(process.env, OAUTH_ENV);

    ({ privateKey: signingKey } = await generateKeyPair("RS256", { extractable: true }));
    const full = await exportJWK(signingKey);
    const jwks = createLocalJWKSet({ keys: [{ kty: full.kty, n: full.n, e: full.e, kid: "k1", alg: "RS256" }] });
    ({ oauthRuntime: runtime } = await import("./oauth"));
    runtime.keyResolver = () => jwks;
    runtime.fetch = async (_url, init) => {
      const body = new URLSearchParams(String(init.body));
      tokenRequests.push(body);
      const verifier = body.get("code_verifier");
      const row = Object.values(state.loginStates).find((item) => item.code_verifier === verifier);
      if (!row) return new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 });
      const idToken = await new SignJWT(nextClaims(row.nonce)).setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuedAt().setExpirationTime("10m").sign(signingKey);
      return new Response(JSON.stringify({ id_token: idToken, token_type: "Bearer" }), { status: 200, headers: { "content-type": "application/json" } });
    };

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
    for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  });
  beforeEach(() => {
    state.executed.length = 0;
    state.audits.length = 0;
    state.identities.length = 0;
    tokenRequests.length = 0;
    for (const table of [state.users, state.memberships, state.loginStates, state.sessions]) for (const key of Object.keys(table)) delete table[key];
    Object.assign(process.env, OAUTH_ENV);
  });
  afterEach(() => { nextClaims = () => ({}); });

  const get = (route: string, cookie?: string) => fetch(`${baseUrl}${route}`, { redirect: "manual", headers: cookie ? { cookie } : {} });
  const setCookies = (response: Response) => response.headers.getSetCookie();
  const cookieValue = (response: Response, name: string) => setCookies(response).map((line) => new RegExp(`^${name}=([^;]*)`).exec(line)?.[1]).find((value) => value !== undefined);

  async function start(provider: "google" | "microsoft") {
    const response = await get(`/api/auth/oauth/${provider}/start`);
    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location")!);
    const oauthState = cookieValue(response, "zipshift_oauth_state")!;
    return { response, location, oauthState };
  }

  const googleClaims = (extra: Record<string, unknown> = {}) => (nonce: string) => ({ iss: "https://accounts.google.com", aud: "google-client", sub: "google-sub-1", email: "ana@example.org", email_verified: true, name: "Ana Pérez", nonce, ...extra });
  const callback = (provider: string, oauthState: string, cookieState = oauthState) => get(`/api/auth/oauth/${provider}/callback?code=auth-code-1&state=${encodeURIComponent(oauthState)}`, `zipshift_oauth_state=${cookieState}`);

  it("lists only the configured providers", async () => {
    expect(await (await get("/api/auth/oauth/providers")).json()).toEqual({ providers: ["google", "microsoft"] });
    delete process.env.MICROSOFT_OAUTH_CLIENT_SECRET;
    expect(await (await get("/api/auth/oauth/providers")).json()).toEqual({ providers: ["google"] });
    delete process.env.APP_BASE_URL;
    expect(await (await get("/api/auth/oauth/providers")).json()).toEqual({ providers: [] });
  });

  it("start redirects with PKCE, state and nonce, keeps only a hash of the state, and sets an httpOnly state cookie", async () => {
    const { response, location, oauthState } = await start("google");
    expect(`${location.origin}${location.pathname}`).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(location.searchParams.get("redirect_uri")).toBe(`${BASE}/api/auth/oauth/google/callback`);
    expect(location.searchParams.get("scope")).toBe("openid email profile");
    expect(location.searchParams.get("code_challenge_method")).toBe("S256");
    expect(location.searchParams.get("state")).toBe(oauthState);
    const cookie = setCookies(response).find((line) => line.startsWith("zipshift_oauth_state="))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Path=\/api\/auth\/oauth/);
    expect(cookie).toMatch(/SameSite=Lax/i);
    const stored = Object.values(state.loginStates);
    expect(stored).toHaveLength(1);
    expect(stored[0].state_hash).not.toBe(oauthState);
    expect(stored[0].nonce).toBe(location.searchParams.get("nonce"));
    const microsoft = await start("microsoft");
    expect(`${microsoft.location.origin}${microsoft.location.pathname}`).toBe("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
    expect(microsoft.location.searchParams.get("redirect_uri")).toBe(`${BASE}/api/auth/oauth/microsoft/callback`);
  });

  it("an unconfigured or unknown provider sends the browser back with a plain error code", async () => {
    delete process.env.GOOGLE_OAUTH_CLIENT_ID;
    expect((await get("/api/auth/oauth/google/start")).headers.get("location")).toBe(`${BASE}/?screen=client-profile&oauth_error=unavailable`);
    expect((await get("/api/auth/oauth/github/start")).headers.get("location")).toBe(`${BASE}/?screen=client-profile&oauth_error=unavailable`);
  });

  it("refuses a callback without this browser's state cookie, or with a different one", async () => {
    nextClaims = googleClaims();
    const { oauthState } = await start("google");
    const noCookie = await get(`/api/auth/oauth/google/callback?code=c&state=${oauthState}`);
    expect(noCookie.headers.get("location")).toBe(`${BASE}/?screen=client-profile&oauth_error=expired`);
    const other = await callback("google", oauthState, "A".repeat(43));
    expect(other.headers.get("location")).toContain("oauth_error=expired");
    expect(tokenRequests).toHaveLength(0);
    expect(Object.keys(state.sessions)).toHaveLength(0);
  });

  it("creates a client account on first sign-in, then signs in through the link; the state is single use", async () => {
    nextClaims = googleClaims();
    const { oauthState } = await start("google");
    const response = await callback("google", oauthState);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(`${BASE}/?screen=client-profile&oauth=created`);
    expect(cookieValue(response, "zipshift_session")).toBeTruthy();
    expect(setCookies(response).some((line) => /^zipshift_oauth_state=;/.test(line))).toBe(true);
    // The token request carried the PKCE verifier and the exact redirect URI.
    expect(tokenRequests[0].get("redirect_uri")).toBe(`${BASE}/api/auth/oauth/google/callback`);
    expect(tokenRequests[0].get("code_verifier")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(tokenRequests[0].get("grant_type")).toBe("authorization_code");
    const users = Object.values(state.users);
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ email: "ana@example.org", display_name: "Ana Pérez", role: "client" });
    expect(state.identities).toEqual([expect.objectContaining({ user_id: users[0].id, provider: "google", provider_subject: "google-sub-1" })]);
    expect(state.executed.some(({ sql }) => sql.startsWith("INSERT INTO client_profiles (user_id, updated_at)"))).toBe(true);
    expect(state.audits.map((row) => row.action)).toEqual(["OAUTH_ACCOUNT_CREATED", "OAUTH_LOGIN_SUCCEEDED"]);
    expect(JSON.stringify(state.audits)).not.toContain("ana@example.org");

    // Replaying the same callback fails: the state was used.
    const replay = await callback("google", oauthState);
    expect(replay.headers.get("location")).toContain("oauth_error=expired");

    // A second sign-in finds the link.
    const again = await start("google");
    const second = await callback("google", again.oauthState);
    expect(second.headers.get("location")).toBe(`${BASE}/?screen=client-profile&oauth=signed_in`);
    expect(Object.values(state.users)).toHaveLength(1);
  });

  it("links a verified email to an existing client account", async () => {
    state.users["client-1"] = { id: "client-1", email: "ana@example.org", display_name: "Ana", role: "client", is_active: 1, locked_until: null };
    nextClaims = googleClaims();
    const { oauthState } = await start("google");
    const response = await callback("google", oauthState);
    expect(response.headers.get("location")).toBe(`${BASE}/?screen=client-profile&oauth=signed_in`);
    expect(state.identities).toEqual([expect.objectContaining({ user_id: "client-1", provider: "google" })]);
    expect(Object.values(state.sessions).map((row) => row.user_id)).toEqual(["client-1"]);
    expect(state.audits.map((row) => row.action)).toEqual(["OAUTH_IDENTITY_LINKED", "OAUTH_LOGIN_SUCCEEDED"]);
  });

  it("refuses staff accounts: no link, no session, an audit row", async () => {
    state.users["staff-1"] = { id: "staff-1", email: "ana@example.org", display_name: "Ana", role: "admin", is_active: 1, locked_until: null };
    nextClaims = googleClaims();
    const { oauthState } = await start("google");
    const response = await callback("google", oauthState);
    expect(response.headers.get("location")).toBe(`${BASE}/?screen=client-profile&oauth_error=staff_account`);
    expect(state.identities).toHaveLength(0);
    expect(Object.keys(state.sessions)).toHaveLength(0);
    expect(state.audits).toEqual([expect.objectContaining({ action: "OAUTH_STAFF_REFUSED", targetId: "staff-1", actorUserId: null })]);
  });

  it("refuses a client-role account that holds a staff membership", async () => {
    state.users["u-1"] = { id: "u-1", email: "ana@example.org", display_name: "Ana", role: "client", is_active: 1, locked_until: null };
    state.memberships["u-1"] = { role: "navigator" };
    nextClaims = googleClaims();
    const { oauthState } = await start("google");
    expect((await callback("google", oauthState)).headers.get("location")).toContain("oauth_error=staff_account");
  });

  it("does not create or link from an unverified email", async () => {
    nextClaims = googleClaims({ email_verified: false });
    const { oauthState } = await start("google");
    expect((await callback("google", oauthState)).headers.get("location")).toContain("oauth_error=email_unverified");
    expect(Object.keys(state.users)).toHaveLength(0);
  });

  it("reports a cancelled sign-in from the provider", async () => {
    const { oauthState } = await start("microsoft");
    const response = await get(`/api/auth/oauth/microsoft/callback?error=access_denied&state=${oauthState}`, `zipshift_oauth_state=${oauthState}`);
    expect(response.headers.get("location")).toBe(`${BASE}/?screen=client-profile&oauth_error=cancelled`);
  });

  it("signs in a Microsoft personal account through the common endpoint", async () => {
    const consumer = "9188040d-6c67-4c5b-b112-36a304b66dad";
    nextClaims = (nonce) => ({ iss: `https://login.microsoftonline.com/${consumer}/v2.0`, tid: consumer, aud: "ms-client", sub: "ms-sub-1", email: "sam@outlook.com", name: "Sam", nonce });
    const { oauthState } = await start("microsoft");
    expect((await callback("microsoft", oauthState)).headers.get("location")).toBe(`${BASE}/?screen=client-profile&oauth=created`);
    expect(state.identities).toEqual([expect.objectContaining({ provider: "microsoft", provider_subject: "ms-sub-1" })]);
  });

  it("asks a new account for its date of birth once, in the profile, instead of blocking sign-up", async () => {
    state.users["client-2"] = { id: "client-2", email: "new@example.org", display_name: "New", role: "client", is_active: 1, locked_until: null };
    state.sessions["client-2-session"] = { id: "client-2-session", user_id: "client-2", expires_at: Date.now() + 3_600_000, created_at: Date.now() };
    const headers = { "x-session-id": "client-2-session", "content-type": "application/json" };
    const profile = await (await fetch(`${baseUrl}/api/profile`, { headers })).json();
    expect(profile.needsDateOfBirth).toBe(true);
    const bad = await fetch(`${baseUrl}/api/profile`, { method: "PUT", headers, body: JSON.stringify({ displayName: "New", dateOfBirth: "2999-01-01" }) });
    expect(bad.status).toBe(400);
    const good = await fetch(`${baseUrl}/api/profile`, { method: "PUT", headers, body: JSON.stringify({ displayName: "New", dateOfBirth: "1990-05-04" }) });
    expect(good.status).toBe(200);
    expect(state.executed.find(({ sql }) => sql.startsWith("UPDATE client_profiles SET date_of_birth = ?"))?.params).toEqual(["1990-05-04", "client-2"]);
  });

  it("refuses a state started for the other provider", async () => {
    nextClaims = googleClaims();
    const { oauthState } = await start("google");
    expect((await callback("microsoft", oauthState)).headers.get("location")).toContain("oauth_error=expired");
  });
});
