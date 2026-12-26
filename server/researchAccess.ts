import { createHmac } from "node:crypto";

/**
 * Server-side route policy for research-only accounts (role `researcher`
 * with no specialist role; see shared/accessPolicy.ts).
 *
 * This is an allowlist: a research-only session may call only the routes
 * below. Every other /api route answers 403 before its handler runs, so a
 * route added later is closed to researchers until someone deliberately
 * allowlists it. Handlers keep their own checks as a second layer.
 *
 * What stays open is public reference data, the account's own session and
 * profile, de-identified aggregates (small-cell suppressed where counts could
 * single someone out), and pseudonymous study records for studies the
 * researcher is a member of.
 */
type RouteRule = { method: string; pattern: RegExp; reason: string };

const SEGMENT = "[^/]+";
const rule = (method: string, path: string, reason: string): RouteRule => ({
  method,
  pattern: new RegExp(`^${path.replaceAll(":id", SEGMENT)}$`),
  reason,
});

export const RESEARCHER_ALLOWED_ROUTES: readonly RouteRule[] = [
  // Public or self-scoped
  rule("GET", "/api/health", "public"),
  rule("GET", "/api/setup/status", "public"),
  rule("POST", "/api/auth/login", "own session"),
  rule("POST", "/api/auth/logout", "own session"),
  rule("POST", "/api/auth/mfa/verify", "own sign-in (second step)"),
  rule("POST", "/api/auth/mfa/enroll", "own two-step sign-in"),
  rule("POST", "/api/auth/mfa/activate", "own two-step sign-in"),
  rule("GET", "/api/invites/:id", "own invite"),
  rule("POST", "/api/invites/accept", "own invite"),
  rule("POST", "/api/auth/forgot-password", "own account"),
  rule("POST", "/api/auth/reset-password", "own account"),
  rule("GET", "/api/auth/me", "own session"),
  rule("GET", "/api/auth/verify", "own session"),
  rule("GET", "/api/profile", "own profile"),
  rule("GET", "/api/saved-resources", "own saved list"),
  rule("PUT", "/api/saved-resources/:id", "own saved list"),
  rule("DELETE", "/api/saved-resources/:id", "own saved list"),
  rule("GET", "/api/cases/mine", "own referrals only (none for staff)"),
  rule("GET", "/api/notifications", "own notices; research items use study pseudonyms"),
  rule("GET", "/api/directory", "public provider directory"),
  rule("GET", "/api/resources/canonical", "public provider directory"),
  rule("GET", "/api/operations/schedules", "public provider hours"),
  rule("GET", "/api/providers", "public provider directory"),
  rule("GET", "/api/coverage/zips", "public coverage list"),
  rule("GET", "/api/emergency-resources", "public"),
  rule("GET", "/api/county-resources", "public"),
  rule("GET", "/api/directory/listings", "public provider directory"),
  rule("GET", "/api/directory/listings/:id", "public provider directory"),
  rule("POST", "/api/directory/listings/:id/report", "anonymous listing problem report; optional short note with personal details stripped"),
  // Directory steward queue: stewards are research-tier accounts. Reports name a public listing and a reason only; the capability check still limits it to directory.edit.
  rule("GET", "/api/staff/directory/reports", "steward queue of anonymous listing reports (no client data); capability-checked"),
  rule("PATCH", "/api/staff/directory/reports/:id", "steward resolves a listing report (no client data); capability-checked"),
  rule("GET", "/api/global-settings", "public theme"),
  rule("GET", "/api/pages/:id", "public pages"),
  rule("POST", "/api/analytics/zip-search", "anonymous aggregate telemetry"),
  rule("POST", "/api/analytics/field-event", "anonymous aggregate telemetry"),
  rule("POST", "/api/feedback", "general feedback; attaching to a referral is refused in the handler"),
  // De-identified aggregates
  rule("GET", "/api/staff/reports/summary", "aggregate counts"),
  rule("GET", "/api/staff/reports/zip-demand", "aggregate, small cells suppressed"),
  rule("GET", "/api/staff/reports/field-test", "aggregate counts"),
  rule("GET", "/api/research/access-outcomes", "aggregate, small cells suppressed"),
  rule("GET", "/api/research/access-outcomes.csv", "aggregate export, audited"),
  rule("GET", "/api/research/handoff-closure", "CE/HMIS closure-code aggregate (CA-510 shape), small cells suppressed"),
  rule("GET", "/api/research/handoff-closure.csv", "CE/HMIS closure-code aggregate export, audited"),
  // Pseudonymous study records, scoped to study membership in the handlers
  rule("GET", "/api/research/studies", "study list (membership-scoped)"),
  rule("GET", "/api/research/studies/:id/research-config", "study configuration (membership-scoped)"),
  rule("GET", "/api/research/studies/:id/participant-controls", "pseudonymous participants (membership-scoped)"),
  rule("GET", "/api/research/studies/:id/export.csv", "pseudonymous study export, second approver required, audited"),
  // Export requests: the handler lets research-only accounts ask only for study exports they are members of.
  rule("GET", "/api/exports/requests", "own export requests"),
  rule("POST", "/api/exports/requests", "request a pseudonymous study export (membership-checked in the handler)"),
  rule("PATCH", "/api/research/participant-controls/:id/retention", "research retention control on a pseudonymous record"),
  rule("POST", "/api/research/participant-controls/:id/withdraw", "research withdrawal on a pseudonymous record"),
  rule("GET", "/api/research/participant-controls/:id/assessments", "pseudonymous measures"),
  // Pathway-audit task events: auditors' codings of public service routes; no participant data; membership-scoped.
  rule("GET", "/api/research/studies/:id/pathway-audits", "pathway-audit task events (no participant data, membership-scoped)"),
  rule("POST", "/api/research/studies/:id/pathway-audits", "record a pathway-audit attempt (no participant data, membership-scoped)"),
  rule("GET", "/api/research/studies/:id/pathway-audits.csv", "pathway-audit task-event export (no participant data), audited"),
  rule("POST", "/api/research/participant-controls/:id/assessments", "pseudonymous measures"),
];

export const RESEARCHER_FORBIDDEN_MESSAGE = "Researcher accounts can use de-identified and aggregate research data only.";

/** Whether a research-only session may call this API route. HEAD follows GET. */
export function isResearcherAllowedRoute(method: string, path: string) {
  const verb = method.toUpperCase() === "HEAD" ? "GET" : method.toUpperCase();
  const cleanPath = path.split("?")[0].replace(/\/+$/, "") || "/";
  return RESEARCHER_ALLOWED_ROUTES.some((entry) => entry.method === verb && entry.pattern.test(cleanPath));
}

/** Minimum length of RESEARCH_PSEUDONYM_SECRET, in bytes (UTF-8). */
export const MIN_RESEARCH_SECRET_BYTES = 32;

export const RESEARCH_SECRET_UNAVAILABLE_MESSAGE = "Research and export features are unavailable until the server's research pseudonym secret is configured.";

/** True when RESEARCH_PSEUDONYM_SECRET is set and at least 32 bytes long. */
export function isResearchSecretConfigured(env: Record<string, string | undefined> = process.env) {
  const configured = env.RESEARCH_PSEUDONYM_SECRET;
  return typeof configured === "string" && Buffer.byteLength(configured, "utf8") >= MIN_RESEARCH_SECRET_BYTES;
}

/**
 * Routes that need the research secret: everything under /api/research and every
 * export endpoint (…/export, …/export.csv, …/export.pdf). These fail closed with 503
 * when the secret is missing so pseudonyms can never silently change between instances.
 */
export function isResearchOrExportRoute(path: string) {
  const cleanPath = path.split("?")[0].replace(/\/+$/, "") || "/";
  return /^\/api\/research(\/|$)/.test(cleanPath) || /\/export(\.[a-z]+)?$/i.test(cleanPath);
}

export class ResearchSecretMissingError extends Error {
  constructor() {
    super(RESEARCH_SECRET_UNAVAILABLE_MESSAGE);
    this.name = "ResearchSecretMissingError";
  }
}

/**
 * The server secret behind pseudonymous research IDs (RESEARCH_PSEUDONYM_SECRET,
 * 32+ random bytes, stable across deployments). There is no per-process fallback:
 * on serverless every instance would mint different pseudonyms, so callers fail closed.
 */
export function researchPseudonymSecret() {
  if (!isResearchSecretConfigured()) throw new ResearchSecretMissingError();
  return process.env.RESEARCH_PSEUDONYM_SECRET as string;
}

/** Stable, non-reversible research ID for a record: HMAC-SHA256 of its ID under the server secret. */
export function pseudonymousId(recordId: string, secret = researchPseudonymSecret()) {
  return `R-${createHmac("sha256", secret).update(`zipshift-research:${recordId}`).digest("hex").slice(0, 20)}`;
}
