import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  MICROSOFT_CONSUMER_TENANT_ID,
  OAUTH_SCOPES,
  OAuthFlowError,
  appBaseUrl,
  buildAuthorizationUrl,
  configuredOAuthProviders,
  createPkcePair,
  decideOAuthAccount,
  displayNameFor,
  hashOAuthState,
  microsoftIssuerValid,
  newOAuthToken,
  oauthProviderConfig,
  oauthRedirectUri,
  oauthReturnUrl,
  oauthRuntime,
  oauthStateMatches,
  pkceChallenge,
  storedStateUsable,
  unusablePasswordHash,
  verifyIdToken,
  type OAuthAccountCandidate,
  type OAuthProviderConfig,
} from "./oauth";
import { verifyPassword } from "./authUtils";

const BASE = "https://zipshift-navigator.vercel.app";
const FULL_ENV = {
  APP_BASE_URL: BASE,
  GOOGLE_OAUTH_CLIENT_ID: "google-client",
  GOOGLE_OAUTH_CLIENT_SECRET: "google-secret",
  MICROSOFT_OAUTH_CLIENT_ID: "ms-client",
  MICROSOFT_OAUTH_CLIENT_SECRET: "ms-secret",
};

describe("provider configuration", () => {
  it("uses the exact production redirect URIs", () => {
    expect(oauthRedirectUri("google", FULL_ENV)).toBe("https://zipshift-navigator.vercel.app/api/auth/oauth/google/callback");
    expect(oauthRedirectUri("microsoft", FULL_ENV)).toBe("https://zipshift-navigator.vercel.app/api/auth/oauth/microsoft/callback");
    expect(oauthRedirectUri("google", { ...FULL_ENV, APP_BASE_URL: `${BASE}/` })).toBe(`${BASE}/api/auth/oauth/google/callback`);
  });

  it("lists only providers whose settings are all present", () => {
    expect(configuredOAuthProviders(FULL_ENV)).toEqual(["google", "microsoft"]);
    expect(configuredOAuthProviders({ ...FULL_ENV, GOOGLE_OAUTH_CLIENT_SECRET: "" })).toEqual(["microsoft"]);
    expect(configuredOAuthProviders({ ...FULL_ENV, MICROSOFT_OAUTH_CLIENT_ID: undefined })).toEqual(["google"]);
    expect(configuredOAuthProviders({ ...FULL_ENV, APP_BASE_URL: undefined })).toEqual([]);
    expect(configuredOAuthProviders({ ...FULL_ENV, APP_BASE_URL: "not a url" })).toEqual([]);
    expect(configuredOAuthProviders({ ...FULL_ENV, MICROSOFT_OAUTH_TENANT: "bad/tenant" })).toEqual(["google"]);
    expect(configuredOAuthProviders({})).toEqual([]);
  });

  it("rejects an APP_BASE_URL with a query, fragment or credentials", () => {
    expect(appBaseUrl({ APP_BASE_URL: `${BASE}?x=1` })).toBeNull();
    expect(appBaseUrl({ APP_BASE_URL: "https://user:pw@example.org" })).toBeNull();
    expect(appBaseUrl({ APP_BASE_URL: "javascript:alert(1)" })).toBeNull();
    expect(appBaseUrl({ APP_BASE_URL: "http://localhost:5173" })).toBe("http://localhost:5173");
  });

  it("defaults the Microsoft tenant to common and honors MICROSOFT_OAUTH_TENANT", () => {
    expect(oauthProviderConfig("microsoft", FULL_ENV)?.authorizationEndpoint).toBe("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
    const tenant = "11111111-2222-3333-4444-555555555555";
    const config = oauthProviderConfig("microsoft", { ...FULL_ENV, MICROSOFT_OAUTH_TENANT: tenant })!;
    expect(config.tokenEndpoint).toBe(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`);
    expect(config.jwksUri).toBe(`https://login.microsoftonline.com/${tenant}/discovery/v2.0/keys`);
  });
});

describe("state and PKCE", () => {
  it("computes the RFC 7636 S256 challenge (Appendix B test vector)", () => {
    expect(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    const pair = createPkcePair();
    expect(pair.verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    expect(pair.challenge).toBe(pkceChallenge(pair.verifier));
  });

  it("makes unpredictable state and nonce values and never stores the raw state", () => {
    const a = newOAuthToken();
    const b = newOAuthToken();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hashOAuthState(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashOAuthState(a)).not.toContain(a);
  });

  it("accepts the callback only when the state equals this browser's state cookie", () => {
    const state = newOAuthToken();
    expect(oauthStateMatches(state, state)).toBe(true);
    expect(oauthStateMatches(state, newOAuthToken())).toBe(false);
    expect(oauthStateMatches(undefined, state)).toBe(false);
    expect(oauthStateMatches(state, undefined)).toBe(false);
    expect(oauthStateMatches(state, [state])).toBe(false);
    expect(oauthStateMatches("short", "short")).toBe(false);
    expect(oauthStateMatches(`${state}x`, state)).toBe(false);
  });

  it("uses a stored state once, for its own provider, before it expires", () => {
    const row = { provider: "google", codeVerifier: createPkcePair().verifier, nonce: newOAuthToken(), expiresAt: 2_000, usedAt: null };
    expect(storedStateUsable(row, "google", 1_000)).toBe(true);
    expect(storedStateUsable(row, "microsoft", 1_000)).toBe(false);
    expect(storedStateUsable(row, "google", 2_000)).toBe(false);
    expect(storedStateUsable({ ...row, usedAt: 1_500 }, "google", 1_000)).toBe(false);
    expect(storedStateUsable(null, "google", 1_000)).toBe(false);
  });

  it("asks for openid email profile only, with S256 PKCE, state and nonce", () => {
    const config = oauthProviderConfig("google", FULL_ENV)!;
    const url = new URL(buildAuthorizationUrl(config, { state: "s".repeat(43), nonce: "n".repeat(43), codeChallenge: "c".repeat(43) }));
    expect(`${url.origin}${url.pathname}`).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("scope")).toBe(OAUTH_SCOPES);
    expect(OAUTH_SCOPES).toBe("openid email profile");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toBe(`${BASE}/api/auth/oauth/google/callback`);
    expect(url.searchParams.get("state")).toBe("s".repeat(43));
    expect(url.searchParams.get("nonce")).toBe("n".repeat(43));
    expect(url.searchParams.get("client_id")).toBe("google-client");
  });

  it("sends the browser back to the profile with a fixed, safe result code", () => {
    expect(oauthReturnUrl(FULL_ENV, { ok: false, error: "staff_account" })).toBe(`${BASE}/?screen=client-profile&oauth_error=staff_account`);
    expect(oauthReturnUrl(FULL_ENV, { ok: true, created: true })).toBe(`${BASE}/?screen=client-profile&oauth=created`);
  });
});

describe("account linking rules", () => {
  const client = (id: string, extra: Partial<OAuthAccountCandidate> = {}): OAuthAccountCandidate => ({ id, isStaff: false, isActive: true, lockedUntil: null, ...extra });
  const verified = { email: "a@example.org", emailVerified: true };
  const nowMs = 10_000;

  it("signs in through an existing link", () => {
    expect(decideOAuthAccount({ identity: verified, linked: client("u1"), byEmail: null, nowMs })).toEqual({ action: "sign_in", userId: "u1" });
    // A linked identity does not need a verified email to sign in again.
    expect(decideOAuthAccount({ identity: { email: null, emailVerified: false }, linked: client("u1"), byEmail: null, nowMs })).toEqual({ action: "sign_in", userId: "u1" });
  });

  it("links a verified email to the matching client account", () => {
    expect(decideOAuthAccount({ identity: verified, linked: null, byEmail: client("u2"), nowMs })).toEqual({ action: "link", userId: "u2" });
  });

  it("refuses staff accounts, whether found by link or by email", () => {
    expect(decideOAuthAccount({ identity: verified, linked: null, byEmail: client("s1", { isStaff: true }), nowMs })).toEqual({ action: "refuse", reason: "staff_account" });
    expect(decideOAuthAccount({ identity: verified, linked: client("s1", { isStaff: true }), byEmail: null, nowMs })).toEqual({ action: "refuse", reason: "staff_account" });
  });

  it("never links or creates from an unverified or missing email", () => {
    expect(decideOAuthAccount({ identity: { email: "a@example.org", emailVerified: false }, linked: null, byEmail: client("u2"), nowMs })).toEqual({ action: "refuse", reason: "email_unverified" });
    expect(decideOAuthAccount({ identity: { email: "a@example.org", emailVerified: false }, linked: null, byEmail: null, nowMs })).toEqual({ action: "refuse", reason: "email_unverified" });
    expect(decideOAuthAccount({ identity: { email: null, emailVerified: false }, linked: null, byEmail: null, nowMs })).toEqual({ action: "refuse", reason: "email_missing" });
  });

  it("refuses inactive and locked accounts", () => {
    expect(decideOAuthAccount({ identity: verified, linked: client("u1", { isActive: false }), byEmail: null, nowMs })).toEqual({ action: "refuse", reason: "account_inactive" });
    expect(decideOAuthAccount({ identity: verified, linked: null, byEmail: client("u1", { lockedUntil: nowMs + 1 }), nowMs })).toEqual({ action: "refuse", reason: "locked" });
    expect(decideOAuthAccount({ identity: verified, linked: null, byEmail: client("u1", { lockedUntil: nowMs - 1 }), nowMs })).toEqual({ action: "link", userId: "u1" });
  });

  it("creates a new client account from a verified email nobody uses", () => {
    expect(decideOAuthAccount({ identity: verified, linked: null, byEmail: null, nowMs })).toEqual({ action: "create" });
  });

  it("names new accounts sensibly and gives them a password hash no password matches", () => {
    expect(displayNameFor({ name: "  Ana   Pérez ", email: "ana@example.org" })).toBe("Ana Pérez");
    expect(displayNameFor({ name: null, email: "jo.smith@example.org" })).toBe("jo smith");
    expect(displayNameFor({ name: "A", email: "x@example.org" })).toBe("ZipShift client");
    const hash = unusablePasswordHash();
    expect(verifyPassword("oauth-only", hash)).toBe(false);
    expect(verifyPassword(hash, hash)).toBe(false);
  });
});

describe("Microsoft multi-tenant issuer validation", () => {
  const tid = "72f988bf-86f1-41af-91ab-2d7cd011db47";
  it("requires iss to be the token's own tenant", () => {
    expect(microsoftIssuerValid("common", `https://login.microsoftonline.com/${tid}/v2.0`, tid)).toBe(true);
    expect(microsoftIssuerValid("common", `https://login.microsoftonline.com/${tid}/v2.0`, "9188040d-6c67-4c5b-b112-36a304b66dad")).toBe(false);
    expect(microsoftIssuerValid("common", `https://evil.example/${tid}/v2.0`, tid)).toBe(false);
    expect(microsoftIssuerValid("common", "https://login.microsoftonline.com/{tenantid}/v2.0", "{tenantid}")).toBe(false);
    expect(microsoftIssuerValid("common", `https://login.microsoftonline.com/${tid}/v2.0`, undefined)).toBe(false);
  });
  it("narrows by the configured tenant", () => {
    const consumerIss = `https://login.microsoftonline.com/${MICROSOFT_CONSUMER_TENANT_ID}/v2.0`;
    expect(microsoftIssuerValid("consumers", consumerIss, MICROSOFT_CONSUMER_TENANT_ID)).toBe(true);
    expect(microsoftIssuerValid("consumers", `https://login.microsoftonline.com/${tid}/v2.0`, tid)).toBe(false);
    expect(microsoftIssuerValid("organizations", consumerIss, MICROSOFT_CONSUMER_TENANT_ID)).toBe(false);
    expect(microsoftIssuerValid("organizations", `https://login.microsoftonline.com/${tid}/v2.0`, tid)).toBe(true);
    expect(microsoftIssuerValid(tid, `https://login.microsoftonline.com/${tid}/v2.0`, tid)).toBe(true);
    expect(microsoftIssuerValid("11111111-2222-3333-4444-555555555555", `https://login.microsoftonline.com/${tid}/v2.0`, tid)).toBe(false);
  });
});

describe("ID token verification", () => {
  let privateKey: CryptoKey;
  let otherKey: CryptoKey;
  let jwk: JWK;
  const originalResolver = oauthRuntime.keyResolver;
  const nowMs = Date.UTC(2026, 11, 13, 12, 0, 0);
  const google = oauthProviderConfig("google", FULL_ENV) as OAuthProviderConfig;
  const microsoft = oauthProviderConfig("microsoft", FULL_ENV) as OAuthProviderConfig;
  const nonce = "n".repeat(43);

  beforeAll(async () => {
    ({ privateKey } = await generateKeyPair("RS256", { extractable: true }));
    const pair = await generateKeyPair("RS256", { extractable: true });
    otherKey = pair.privateKey;
  });
  afterEach(() => { oauthRuntime.keyResolver = originalResolver; });

  async function useKey(key: CryptoKey) {
    // Export the public half of the signing key as the provider's JWKS.
    const full = await exportJWK(key);
    jwk = { kty: full.kty, n: full.n, e: full.e, kid: "k1", alg: "RS256", use: "sig" };
    oauthRuntime.keyResolver = () => createLocalJWKSet({ keys: [jwk] });
  }

  const sign = (claims: Record<string, unknown>, key: CryptoKey = privateKey) =>
    new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuedAt(Math.floor(nowMs / 1000)).setExpirationTime(Math.floor(nowMs / 1000) + 600).sign(key);

  it("accepts a valid Google token and reads a verified email", async () => {
    await useKey(privateKey);
    const token = await sign({ iss: "https://accounts.google.com", aud: "google-client", sub: "g-123", email: "Ana@Example.org", email_verified: true, name: "Ana", nonce });
    expect(await verifyIdToken(google, token, nonce, nowMs)).toEqual({ provider: "google", subject: "g-123", email: "ana@example.org", emailVerified: true, name: "Ana" });
  });

  it("treats a Google email without email_verified as unverified", async () => {
    await useKey(privateKey);
    const token = await sign({ iss: "accounts.google.com", aud: "google-client", sub: "g-1", email: "a@example.org", email_verified: false, nonce });
    expect((await verifyIdToken(google, token, nonce, nowMs)).emailVerified).toBe(false);
  });

  it("rejects a wrong nonce, audience, issuer, signature or an expired token", async () => {
    await useKey(privateKey);
    const base = { iss: "https://accounts.google.com", aud: "google-client", sub: "g-1", email: "a@example.org", email_verified: true, nonce };
    const expectCode = async (token: string, code: string, at = nowMs) => {
      const error = await verifyIdToken(google, token, nonce, at).catch((caught) => caught);
      expect(error).toBeInstanceOf(OAuthFlowError);
      expect((error as OAuthFlowError).code).toBe(code);
    };
    await expectCode(await sign({ ...base, nonce: "x".repeat(43) }), "expired");
    await expectCode(await sign({ ...base, aud: "someone-else" }), "provider_error");
    await expectCode(await sign({ ...base, iss: "https://evil.example" }), "provider_error");
    await expectCode(await sign(base, otherKey), "provider_error");
    await expectCode(await sign(base), "provider_error", nowMs + 60 * 60 * 1000);
  });

  it("verifies Microsoft tokens against the token's tenant and only trusts personal-account or xms_edov emails", async () => {
    await useKey(privateKey);
    const work = "72f988bf-86f1-41af-91ab-2d7cd011db47";
    const claims = (tid: string, extra: Record<string, unknown> = {}) => ({ iss: `https://login.microsoftonline.com/${tid}/v2.0`, tid, aud: "ms-client", sub: "m-1", email: "a@contoso.com", name: "A Person", nonce, ...extra });
    expect((await verifyIdToken(microsoft, await sign(claims(MICROSOFT_CONSUMER_TENANT_ID)), nonce, nowMs)).emailVerified).toBe(true);
    expect((await verifyIdToken(microsoft, await sign(claims(work)), nonce, nowMs)).emailVerified).toBe(false);
    expect((await verifyIdToken(microsoft, await sign(claims(work, { xms_edov: true })), nonce, nowMs)).emailVerified).toBe(true);
    const mismatched = await sign({ ...claims(work), iss: `https://login.microsoftonline.com/${MICROSOFT_CONSUMER_TENANT_ID}/v2.0` });
    await expect(verifyIdToken(microsoft, mismatched, nonce, nowMs)).rejects.toBeInstanceOf(OAuthFlowError);
  });
});
