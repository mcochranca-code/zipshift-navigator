import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";

/**
 * "Continue with Google" / "Continue with Microsoft" for the optional CLIENT account.
 *
 * OpenID Connect authorization code flow with PKCE (S256), a random state and a nonce, done
 * server-side with fetch + jose. Staff accounts never sign in this way: staff keep password + MFA.
 *
 * - GET /api/auth/oauth/providers                 which buttons to show (configured providers only)
 * - GET /api/auth/oauth/:provider/start           302 to the provider; sets the state cookie
 * - GET /api/auth/oauth/:provider/callback        verifies, links or creates the client account, 302 back
 *
 * The state, PKCE verifier and nonce live in `oauth_login_states` (10 minutes, single use) keyed by a
 * SHA-256 of the state. The browser also holds the raw state in an httpOnly cookie, and the callback
 * requires the cookie to equal the `state` query value, so a callback URL started in another browser
 * (login CSRF) is refused.
 */

export const OAUTH_PROVIDERS = ["google", "microsoft"] as const;
export type OAuthProviderId = (typeof OAUTH_PROVIDERS)[number];
export const OAUTH_SCOPES = "openid email profile";
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
export const OAUTH_STATE_COOKIE = "zipshift_oauth_state";
/** Requests per client address per 15 minutes, for start and callback each. */
export const OAUTH_RATE_LIMIT_MAX = 20;
export const OAUTH_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

/** Microsoft's tenant for personal (consumer) accounts. */
export const MICROSOFT_CONSUMER_TENANT_ID = "9188040d-6c67-4c5b-b112-36a304b66dad";
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Error codes the callback sends back in `?oauth_error=`. Plain-language text lives in the client. */
export const OAUTH_ERROR_CODES = [
  "cancelled",
  "expired",
  "unavailable",
  "provider_error",
  "email_missing",
  "email_unverified",
  "staff_account",
  "account_inactive",
  "locked",
  "rate_limited",
] as const;
export type OAuthErrorCode = (typeof OAUTH_ERROR_CODES)[number];

type Env = Record<string, string | undefined>;

export type OAuthProviderConfig = {
  id: OAuthProviderId;
  clientId: string;
  clientSecret: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwksUri: string;
  /** Microsoft only: the configured tenant segment (common, organizations, consumers, a GUID or a domain). */
  tenant?: string;
  redirectUri: string;
};

export function isOAuthProviderId(value: unknown): value is OAuthProviderId {
  return typeof value === "string" && (OAUTH_PROVIDERS as readonly string[]).includes(value);
}

/** APP_BASE_URL without a trailing slash, or null when it is not an http(s) origin. */
export function appBaseUrl(env: Env = process.env): string | null {
  const raw = (env.APP_BASE_URL || "").trim().replace(/\/+$/, "");
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.search || url.hash || url.username || url.password) return null;
    return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

/** The exact redirect URI registered with each provider. */
export function oauthRedirectUri(provider: OAuthProviderId, env: Env = process.env) {
  const base = appBaseUrl(env);
  return base ? `${base}/api/auth/oauth/${provider}/callback` : null;
}

function microsoftTenant(env: Env) {
  const tenant = (env.MICROSOFT_OAUTH_TENANT || "common").trim() || "common";
  return /^[A-Za-z0-9.-]{1,100}$/.test(tenant) ? tenant : null;
}

/** The provider's endpoints and credentials, or null when any setting it needs is missing. */
export function oauthProviderConfig(provider: OAuthProviderId, env: Env = process.env): OAuthProviderConfig | null {
  const redirectUri = oauthRedirectUri(provider, env);
  if (!redirectUri) return null;
  if (provider === "google") {
    const clientId = (env.GOOGLE_OAUTH_CLIENT_ID || "").trim();
    const clientSecret = (env.GOOGLE_OAUTH_CLIENT_SECRET || "").trim();
    if (!clientId || !clientSecret) return null;
    return {
      id: "google",
      clientId,
      clientSecret,
      authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
      tokenEndpoint: "https://oauth2.googleapis.com/token",
      jwksUri: "https://www.googleapis.com/oauth2/v3/certs",
      redirectUri,
    };
  }
  const clientId = (env.MICROSOFT_OAUTH_CLIENT_ID || "").trim();
  const clientSecret = (env.MICROSOFT_OAUTH_CLIENT_SECRET || "").trim();
  const tenant = microsoftTenant(env);
  if (!clientId || !clientSecret || !tenant) return null;
  const authority = `https://login.microsoftonline.com/${tenant}`;
  return {
    id: "microsoft",
    clientId,
    clientSecret,
    authorizationEndpoint: `${authority}/oauth2/v2.0/authorize`,
    tokenEndpoint: `${authority}/oauth2/v2.0/token`,
    jwksUri: `${authority}/discovery/v2.0/keys`,
    tenant,
    redirectUri,
  };
}

/** Providers whose settings are all present, in display order. Missing settings hide the button. */
export function configuredOAuthProviders(env: Env = process.env): OAuthProviderId[] {
  return OAUTH_PROVIDERS.filter((provider) => oauthProviderConfig(provider, env) !== null);
}

const base64Url = (buffer: Buffer) => buffer.toString("base64url");

/** RFC 7636 S256: the challenge is BASE64URL(SHA-256(ASCII(verifier))). */
export function pkceChallenge(verifier: string) {
  return base64Url(createHash("sha256").update(verifier, "ascii").digest());
}

export function createPkcePair() {
  const verifier = base64Url(randomBytes(32)); // 43 characters, within RFC 7636's 43–128
  return { verifier, challenge: pkceChallenge(verifier) };
}

/** 256-bit random value, URL-safe (state and nonce). */
export function newOAuthToken() {
  return base64Url(randomBytes(32));
}

/** What the database stores in place of the raw state. */
export function hashOAuthState(state: string) {
  return createHash("sha256").update(`zipshift-oauth-state:${state}`).digest("hex");
}

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{32,128}$/;

/** True when the state in the callback URL equals the state cookie this browser holds. */
export function oauthStateMatches(cookieValue: unknown, queryValue: unknown) {
  if (typeof cookieValue !== "string" || typeof queryValue !== "string") return false;
  if (!TOKEN_SHAPE.test(cookieValue) || !TOKEN_SHAPE.test(queryValue)) return false;
  const a = Buffer.from(cookieValue);
  const b = Buffer.from(queryValue);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** A stored login state row, as read back at the callback. */
export type StoredOAuthState = { provider: string; codeVerifier: string; nonce: string; expiresAt: number; usedAt: number | null };

/** Whether a stored state row may finish this callback. */
export function storedStateUsable(row: StoredOAuthState | null | undefined, provider: OAuthProviderId, nowMs: number) {
  return Boolean(row && row.provider === provider && row.usedAt === null && row.expiresAt > nowMs && TOKEN_SHAPE.test(row.codeVerifier) && TOKEN_SHAPE.test(row.nonce));
}

export function buildAuthorizationUrl(config: OAuthProviderConfig, params: { state: string; nonce: string; codeChallenge: string }) {
  const url = new URL(config.authorizationEndpoint);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", OAUTH_SCOPES);
  url.searchParams.set("state", params.state);
  url.searchParams.set("nonce", params.nonce);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("prompt", "select_account");
  if (config.id === "microsoft") url.searchParams.set("response_mode", "query");
  return url.toString();
}

/** Seams for tests: the token endpoint call and the signing-key lookup. */
export const oauthRuntime: {
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  keyResolver: (config: OAuthProviderConfig) => JWTVerifyGetKey;
} = {
  fetch: (input, init) => globalThis.fetch(input, init),
  keyResolver: remoteKeyResolver,
};

const remoteKeySets = new Map<string, JWTVerifyGetKey>();
function remoteKeyResolver(config: OAuthProviderConfig): JWTVerifyGetKey {
  let keys = remoteKeySets.get(config.jwksUri);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(config.jwksUri), { timeoutDuration: 5000, cooldownDuration: 30_000, cacheMaxAge: 60 * 60 * 1000 });
    remoteKeySets.set(config.jwksUri, keys);
  }
  return keys;
}

export class OAuthFlowError extends Error {
  constructor(public readonly code: OAuthErrorCode, message: string) {
    super(message);
    this.name = "OAuthFlowError";
  }
}

/** Exchanges the authorization code (with the PKCE verifier) for the provider's ID token. */
export async function exchangeAuthorizationCode(config: OAuthProviderConfig, code: string, codeVerifier: string) {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: config.redirectUri,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    code_verifier: codeVerifier,
  });
  let response: Response;
  try {
    response = await oauthRuntime.fetch(config.tokenEndpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: body.toString(),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new OAuthFlowError("provider_error", "The token endpoint did not answer.");
  }
  const payload = (await response.json().catch(() => null)) as { id_token?: unknown; error?: unknown } | null;
  if (!response.ok || !payload || typeof payload.id_token !== "string") {
    throw new OAuthFlowError("provider_error", `Token exchange failed (${response.status}${payload && typeof payload.error === "string" ? `, ${payload.error}` : ""}).`);
  }
  return payload.id_token;
}

/** What ZipShift keeps from a verified ID token. */
export type OAuthIdentity = {
  provider: OAuthProviderId;
  subject: string;
  email: string | null;
  /** True only when the provider vouches that the user controls the email address. */
  emailVerified: boolean;
  name: string | null;
};

const GOOGLE_ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

/**
 * Microsoft's multi-tenant endpoints (common, organizations) sign tokens with the user's own tenant
 * as issuer, so the issuer is checked against the token's `tid` rather than a fixed value:
 * iss must be exactly https://login.microsoftonline.com/{tid}/v2.0 with a GUID tid, and tid must
 * fit the configured tenant (its own GUID, consumers only, organizations excluding consumers).
 */
export function microsoftIssuerValid(tenant: string, issuer: unknown, tid: unknown) {
  if (typeof issuer !== "string" || typeof tid !== "string" || !GUID.test(tid)) return false;
  if (issuer !== `https://login.microsoftonline.com/${tid}/v2.0`) return false;
  const configured = tenant.toLowerCase();
  if (GUID.test(configured)) return tid.toLowerCase() === configured;
  if (configured === "consumers") return tid.toLowerCase() === MICROSOFT_CONSUMER_TENANT_ID;
  if (configured === "organizations") return tid.toLowerCase() !== MICROSOFT_CONSUMER_TENANT_ID;
  // common, or a verified domain name: the authority already limits who can sign in.
  return true;
}

function isTrue(value: unknown) {
  return value === true || value === "true" || value === 1 || value === "1";
}

function cleanEmail(value: unknown) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? email : null;
}

/** Verifies the ID token's signature, audience, issuer, expiry and nonce, then reads the identity. */
export async function verifyIdToken(config: OAuthProviderConfig, idToken: string, expectedNonce: string, nowMs = Date.now()): Promise<OAuthIdentity> {
  let payload: JWTPayload;
  try {
    const header = decodeProtectedHeader(idToken);
    if (header.alg !== "RS256") throw new Error("unexpected alg");
    ({ payload } = await jwtVerify(idToken, oauthRuntime.keyResolver(config), {
      audience: config.clientId,
      algorithms: ["RS256"],
      currentDate: new Date(nowMs),
      clockTolerance: 120,
      requiredClaims: ["iss", "sub", "aud", "exp", "iat"],
    }));
  } catch {
    throw new OAuthFlowError("provider_error", "The ID token could not be verified.");
  }
  if (config.id === "google" ? !GOOGLE_ISSUERS.has(String(payload.iss)) : !microsoftIssuerValid(config.tenant || "common", payload.iss, payload.tid)) {
    throw new OAuthFlowError("provider_error", "The ID token issuer is not accepted.");
  }
  // Multiple audiences must still name us as the authorized party.
  if (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== config.clientId) {
    throw new OAuthFlowError("provider_error", "The ID token was issued to another party.");
  }
  const nonce = typeof payload.nonce === "string" ? payload.nonce : "";
  const a = Buffer.from(nonce);
  const b = Buffer.from(expectedNonce);
  if (!nonce || a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new OAuthFlowError("expired", "The ID token nonce does not match this sign-in.");
  }
  if (typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 255) {
    throw new OAuthFlowError("provider_error", "The ID token has no subject.");
  }
  const email = cleanEmail(payload.email);
  // Google states email_verified. Microsoft sends no such claim: a personal account's email is the
  // account itself; a work account's email counts only with the xms_edov optional claim (the
  // tenant owns the email's domain). Without it the email cannot be used to link or create.
  const emailVerified = Boolean(email) && (config.id === "google"
    ? isTrue(payload.email_verified)
    : String(payload.tid).toLowerCase() === MICROSOFT_CONSUMER_TENANT_ID || isTrue(payload.xms_edov));
  const name = typeof payload.name === "string" && payload.name.trim() ? payload.name.trim() : null;
  return { provider: config.id, subject: payload.sub, email, emailVerified, name };
}

/** An account as the linking rules see it. */
export type OAuthAccountCandidate = { id: string; isStaff: boolean; isActive: boolean; lockedUntil: number | null };

export type OAuthAccountDecision =
  | { action: "sign_in"; userId: string }
  | { action: "link"; userId: string }
  | { action: "create" }
  | { action: "refuse"; reason: Extract<OAuthErrorCode, "staff_account" | "account_inactive" | "locked" | "email_missing" | "email_unverified"> };

/**
 * The linking rules.
 * 1. An identity already linked signs in to its account (still refused for staff, inactive, locked).
 * 2. Otherwise a verified email that matches a client account links to it and signs in.
 *    A matching staff account is refused: staff sign in with password + two-step sign-in.
 * 3. Otherwise a new client account is created, but only from a verified email.
 */
export function decideOAuthAccount(input: { identity: Pick<OAuthIdentity, "email" | "emailVerified">; linked: OAuthAccountCandidate | null; byEmail: OAuthAccountCandidate | null; nowMs: number }): OAuthAccountDecision {
  const check = (account: OAuthAccountCandidate) => {
    if (account.isStaff) return { action: "refuse", reason: "staff_account" } as const;
    if (!account.isActive) return { action: "refuse", reason: "account_inactive" } as const;
    if (account.lockedUntil !== null && account.lockedUntil > input.nowMs) return { action: "refuse", reason: "locked" } as const;
    return null;
  };
  if (input.linked) return check(input.linked) ?? { action: "sign_in", userId: input.linked.id };
  if (!input.identity.email) return { action: "refuse", reason: "email_missing" };
  if (!input.identity.emailVerified) return { action: "refuse", reason: "email_unverified" };
  if (input.byEmail) return check(input.byEmail) ?? { action: "link", userId: input.byEmail.id };
  return { action: "create" };
}

/** Display name for a new account: the provider's name, else the email's local part. */
export function displayNameFor(identity: Pick<OAuthIdentity, "name" | "email">) {
  const fromName = (identity.name || "").replace(/\s+/g, " ").trim().slice(0, 100);
  if (fromName.length >= 2) return fromName;
  const local = (identity.email || "").split("@")[0].replace(/[._+-]+/g, " ").trim().slice(0, 100);
  return local.length >= 2 ? local : "ZipShift client";
}

/**
 * Stored in app_users.password_hash for accounts made with Google or Microsoft. It has no
 * scrypt hash of the right length, so verifyPassword always refuses it; the person can still set a
 * password later with "Forgot password?".
 */
export function unusablePasswordHash() {
  return `oauth-only:${randomBytes(16).toString("hex")}`;
}

/** Where the callback sends the browser: the profile screen, with a result or a safe error code. */
export function oauthReturnUrl(env: Env, result: { ok: true; created: boolean } | { ok: false; error: OAuthErrorCode }) {
  const base = appBaseUrl(env) || "";
  const query = new URLSearchParams({ screen: "client-profile" });
  if (result.ok) query.set("oauth", result.created ? "created" : "signed_in");
  else query.set("oauth_error", result.error);
  return `${base}/?${query.toString()}`;
}

/** Salted, day-scoped hash of the client address for the OAuth rate limit (raw IPs are never stored). */
let processSalt: string | null = null;
export function oauthBucketKey(kind: "start" | "callback", ip: string, nowMs: number, env: Env = process.env) {
  const configured = env.RATE_LIMIT_SALT || env.RESEARCH_PSEUDONYM_SECRET;
  const salt = configured && configured.length >= 16 ? configured : (processSalt ??= randomBytes(32).toString("hex"));
  const day = new Date(nowMs).toISOString().slice(0, 10);
  return createHash("sha256").update(`${salt}|oauth-${kind}|${day}|${ip}`).digest("hex").slice(0, 48);
}
