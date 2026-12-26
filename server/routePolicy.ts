import type { Capability } from "../shared/permissions";

/**
 * Route policy: every /api route the server registers, with who may reach it.
 * Enforced by one middleware before any handler (`requireCapability`), so a
 * capability check can never be forgotten in a handler. Handlers keep their
 * own scope checks (own caseload, team, agency, break-glass) as a second layer.
 *
 * - public: no session needed (handlers may still read an optional session)
 * - session: any signed-in account; the handler scopes what it returns
 * - client: client accounts only
 * - capability: staff holding at least one of `anyOf` in shared/permissions.ts
 *
 * A route missing from this table is refused for staff (test-enforced: every
 * route in server/index.ts must appear here).
 */
export type RoutePolicy =
  | { access: "public" }
  | { access: "session" }
  | { access: "client" }
  | { access: "capability"; anyOf: Capability[] };

type Entry = { method: string; path: string; pattern: RegExp; policy: RoutePolicy };

const SEGMENT = "[^/]+";
function compile(path: string) {
  const escaped = path.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/:[A-Za-z]+/g, SEGMENT);
  return new RegExp(`^${escaped}$`);
}

const PUBLIC: RoutePolicy = { access: "public" };
const SESSION: RoutePolicy = { access: "session" };
const CLIENT: RoutePolicy = { access: "client" };
const cap = (...anyOf: Capability[]): RoutePolicy => ({ access: "capability", anyOf });

const TABLE: Array<[string, string, RoutePolicy]> = [
  // Public reference data, sign-in, setup, intake
  ["GET", "/api/health", PUBLIC],
  ["GET", "/api/setup/status", PUBLIC],
  ["POST", "/api/setup/admin", PUBLIC],
  ["POST", "/api/auth/register", PUBLIC],
  ["POST", "/api/auth/login", PUBLIC],
  ["POST", "/api/auth/mfa/verify", PUBLIC],
  ["POST", "/api/auth/forgot-password", PUBLIC],
  ["POST", "/api/auth/reset-password", PUBLIC],
  ["POST", "/api/auth/logout", PUBLIC],
  ["GET", "/api/auth/me", PUBLIC],
  ["GET", "/api/auth/verify", PUBLIC],
  ["GET", "/api/invites/:token", PUBLIC],
  ["POST", "/api/invites/accept", PUBLIC],
  ["GET", "/api/directory", PUBLIC],
  ["GET", "/api/resources/canonical", PUBLIC],
  ["GET", "/api/operations/schedules", PUBLIC],
  ["GET", "/api/providers", PUBLIC],
  ["GET", "/api/coverage/zips", PUBLIC],
  ["POST", "/api/analytics/zip-search", PUBLIC],
  ["POST", "/api/analytics/field-event", PUBLIC],
  ["POST", "/api/intake", PUBLIC],
  ["GET", "/api/referrals/status/:code", PUBLIC],
  ["GET", "/api/emergency-resources", PUBLIC],
  ["GET", "/api/county-resources", PUBLIC],
  ["GET", "/api/directory/listings", PUBLIC],
  ["GET", "/api/directory/listings/:id", PUBLIC],
  ["POST", "/api/directory/listings/:id/report", PUBLIC],
  ["POST", "/api/feedback", PUBLIC],
  ["GET", "/api/global-settings", PUBLIC],
  ["GET", "/api/pages/:slug", PUBLIC],
  // Partner acknowledgement link (single use, 7 days): referral code, service and sending agency only.
  ["GET", "/api/handoff-ack/:token", PUBLIC],
  ["POST", "/api/handoff-ack/:token", PUBLIC],

  // Own account
  ["POST", "/api/auth/mfa/enroll", SESSION],
  ["POST", "/api/auth/mfa/activate", SESSION],
  ["GET", "/api/profile", SESSION],
  ["PUT", "/api/profile", SESSION],
  ["GET", "/api/saved-resources", SESSION],
  ["PUT", "/api/saved-resources/:providerId", SESSION],
  ["DELETE", "/api/saved-resources/:providerId", SESSION],
  ["GET", "/api/cases/mine", SESSION],
  ["GET", "/api/notifications", SESSION],
  ["GET", "/api/cases/:caseId/events", SESSION],
  ["POST", "/api/events", SESSION],
  ["POST", "/api/cases/:caseId/outcome", CLIENT],
  ["GET", "/api/profile/consents", CLIENT],
  ["POST", "/api/profile/consents", CLIENT],

  // Casework
  ["GET", "/api/staff/cases", cap("case.view")],
  ["PATCH", "/api/staff/cases/:caseId", cap("case.update", "caseload.manage")],
  ["POST", "/api/staff/navigator-events", cap("contact.quick_log")],
  ["PATCH", "/api/staff/cases/:caseId/housing-status", cap("case.update")],
  ["GET", "/api/staff/cases/:caseId/outcomes", cap("case.view")],
  ["POST", "/api/staff/cases/:caseId/outcomes", cap("outcome.record")],
  ["POST", "/api/staff/break-glass", cap("case.view")],
  ["GET", "/api/staff/handoffs/incoming", cap("handoff.respond")],
  ["GET", "/api/staff/handoffs/outgoing", cap("handoff.create")],
  // Handoff state machine (PR 3). Handlers scope each handoff (sender's case scope or receiving agency) and answer 404 outside it.
  ["GET", "/api/staff/cases/:caseId/handoffs", cap("case.view")],
  ["POST", "/api/staff/cases/:caseId/handoffs", cap("handoff.create")],
  ["GET", "/api/staff/handoffs/:handoffId", cap("case.view", "handoff.respond")],
  ["POST", "/api/staff/handoffs/:handoffId/transitions", cap("handoff.create", "handoff.respond", "outcome.record")],
  ["GET", "/api/staff/handoffs/:handoffId/packet", cap("case.view", "handoff.respond")],
  ["GET", "/api/staff/handoffs/:handoffId/try-next", cap("handoff.create")],
  ["POST", "/api/staff/handoffs/:handoffId/ack-link", cap("handoff.create")],
  ["GET", "/api/staff/work-items", cap("case.view", "team.view")],
  ["GET", "/api/staff/yellowbook/cases/:caseId", cap("encounter.note")],
  ["POST", "/api/staff/yellowbook", cap("encounter.note")],
  ["GET", "/api/staff/yellowbook/:encounterId/events", cap("encounter.note")],
  ["GET", "/api/staff/yellowbook/:encounterId/export.pdf", cap("encounter.note")],
  ["PATCH", "/api/staff/yellowbook/:encounterId", cap("encounter.note")],
  ["GET", "/api/intake-library", cap("case.view")],
  ["POST", "/api/intake-library/assemble", cap("case.update")],
  ["GET", "/api/intake-library/forms/:formId/manifest", cap("case.view")],
  ["GET", "/api/care-portal/cases/:caseId/intake-forms", cap("case.view")],
  ["POST", "/api/care-portal/cases/:caseId/intake-forms", cap("case.update")],
  ["GET", "/api/care-portal/intake-forms/:sessionId", cap("case.view")],
  ["PATCH", "/api/care-portal/intake-forms/:sessionId", cap("case.update")],
  ["POST", "/api/care-portal/intake-forms/:sessionId/submit", cap("case.update")],
  ["POST", "/api/care-portal/intake-forms/:sessionId/reopen", cap("case.update")],
  ["POST", "/api/care-portal/intake-forms/:sessionId/finalize", cap("case.update")],
  ["GET", "/api/care-portal/cases/:caseId/intake-handoff/preview", cap("handoff.create")],
  ["POST", "/api/care-portal/cases/:caseId/intake-handoff", cap("handoff.create")],
  ["GET", "/api/care-portal/cases/:caseId/documents", cap("case.view")],
  ["POST", "/api/care-portal/cases/:caseId/files", cap("case.update")],
  ["GET", "/api/care-portal/files/:fileId/download", cap("case.view")],
  ["PATCH", "/api/care-portal/files/:fileId/status", cap("case.update")],
  ["POST", "/api/care-portal/files/:fileId/signatures", cap("case.update")],
  ["GET", "/api/care-portal/milestones", cap("case.view")],
  ["POST", "/api/care-portal/cases/:caseId/milestones", cap("case.update")],
  ["PATCH", "/api/care-portal/milestones/:milestoneId", cap("case.update")],
  ["GET", "/api/care-portal/milestones/:milestoneId/audit", cap("case.view")],
  ["GET", "/api/care-portal/tasks", cap("case.view")],
  ["POST", "/api/care-portal/cases/:caseId/tasks", cap("case.update")],
  ["PATCH", "/api/care-portal/tasks/:taskId", cap("case.update")],
  ["GET", "/api/care-portal/queue", cap("case.view")],
  ["GET", "/api/care-portal/dashboard", cap("case.view")],
  ["GET", "/api/care-portal/cases/:caseId", cap("case.view")],
  ["POST", "/api/care-portal/cases/:caseId/documents", cap("case.update")],
  ["PATCH", "/api/care-portal/documents/:documentId", cap("case.update")],
  ["POST", "/api/care-portal/documents/:documentId/signatures", cap("case.update")],
  ["POST", "/api/care-portal/cases/:caseId/handoffs", cap("handoff.create")],
  ["PATCH", "/api/care-portal/handoffs/:handoffId", cap("handoff.respond")],

  // Directory steward queue (listing problem reports). Every directory.edit scope may read; the handler lets
  // only the steward's full scope or an administrator resolve.
  ["GET", "/api/staff/directory/reports", cap("directory.edit", "admin.manage")],
  ["PATCH", "/api/staff/directory/reports/:reportId", cap("directory.edit", "admin.manage")],

  // Reports and exports
  ["GET", "/api/staff/reports/field-test", cap("reports.aggregate")],
  ["GET", "/api/staff/reports/zip-demand", cap("reports.aggregate")],
  ["GET", "/api/staff/reports/summary", cap("reports.aggregate")],
  ["GET", "/api/research/access-outcomes", cap("reports.aggregate")],
  ["GET", "/api/research/access-outcomes.csv", cap("reports.aggregate")],
  ["GET", "/api/research/handoff-closure", cap("reports.aggregate")],
  ["GET", "/api/research/handoff-closure.csv", cap("reports.aggregate")],
  ["GET", "/api/staff/reports/export", cap("case.export")],
  ["POST", "/api/exports/requests", cap("case.export", "research.export")],
  ["GET", "/api/exports/requests", cap("case.export", "research.export")],
  ["POST", "/api/admin/export-requests/:requestId/approve", cap("admin.manage")],
  ["POST", "/api/admin/export-requests/:requestId/deny", cap("admin.manage")],

  // Research (pseudonymous)
  ["GET", "/api/research/studies", cap("research.study", "research.enroll", "coding.blind")], // coders pick the study they record pathway-audit codings in
  ["GET", "/api/research/studies/:studyId/research-config", cap("research.study")],
  ["GET", "/api/research/studies/:studyId/participant-controls", cap("research.study")],
  ["POST", "/api/research/studies/:studyId/participant-controls", cap("research.enroll")],
  ["PATCH", "/api/research/participant-controls/:controlId/retention", cap("research.study")],
  ["POST", "/api/research/participant-controls/:controlId/withdraw", cap("research.study")],
  ["GET", "/api/research/participant-controls/:controlId/assessments", cap("research.study")],
  ["POST", "/api/research/participant-controls/:controlId/assessments", cap("research.study", "clinical.forms")],
  ["GET", "/api/research/studies/:studyId/export.csv", cap("research.export")],
  // Pathway-audit task events (Route to Help D3): study-membership scoped in the handlers; no participant data.
  ["GET", "/api/research/studies/:studyId/pathway-audits", cap("research.study", "coding.blind")],
  ["POST", "/api/research/studies/:studyId/pathway-audits", cap("research.study", "coding.blind")],
  ["GET", "/api/research/studies/:studyId/pathway-audits.csv", cap("research.study", "coding.blind")],

  // Administration: users, agencies, invites, settings
  ["GET", "/api/admin/database-parity", cap("admin.manage")],
  ["GET", "/api/admin/database-health", cap("admin.manage")],
  ["GET", "/api/admin/users", cap("admin.manage")],
  ["PATCH", "/api/admin/users/:userId", cap("admin.manage")],
  ["POST", "/api/admin/users/:userId/reset-link", cap("admin.manage")],
  ["POST", "/api/admin/users/:userId/mfa-reset", cap("admin.manage")],
  ["GET", "/api/admin/agencies", cap("admin.manage")],
  ["POST", "/api/admin/agencies", cap("admin.manage")],
  ["PATCH", "/api/admin/agencies/:agencyId", cap("admin.manage")],
  ["GET", "/api/admin/memberships", cap("admin.manage")],
  ["POST", "/api/admin/memberships", cap("admin.manage")],
  ["PATCH", "/api/admin/memberships/:membershipId", cap("admin.manage")],
  ["GET", "/api/admin/invites", cap("admin.manage")],
  ["POST", "/api/admin/invites", cap("admin.manage")],
  ["POST", "/api/admin/invites/:inviteId/revoke", cap("admin.manage")],
  ["GET", "/api/admin/studies", cap("admin.manage")],
  ["POST", "/api/admin/studies", cap("admin.manage")],
  ["PATCH", "/api/admin/studies/:studyId", cap("admin.manage")],
  ["GET", "/api/admin/studies/:studyId", cap("admin.manage")],
  ["POST", "/api/admin/studies/:studyId/protocols", cap("admin.manage")],
  ["PATCH", "/api/admin/protocols/:protocolId", cap("admin.manage")],
  ["POST", "/api/admin/studies/:studyId/members", cap("admin.manage")],
  ["GET", "/api/admin/studies/:studyId/research-config", cap("admin.manage")],
  ["POST", "/api/admin/studies/:studyId/dictionaries", cap("admin.manage")],
  ["GET", "/api/admin/dictionaries/:dictionaryId", cap("admin.manage")],
  ["PATCH", "/api/admin/dictionaries/:dictionaryId", cap("admin.manage")],
  ["POST", "/api/admin/dictionaries/:dictionaryId/variables", cap("admin.manage")],
  ["PATCH", "/api/admin/dictionary-variables/:variableId", cap("admin.manage")],
  ["POST", "/api/admin/studies/:studyId/instruments", cap("admin.manage")],
  ["GET", "/api/admin/instruments/:instrumentId", cap("admin.manage")],
  ["PATCH", "/api/admin/instruments/:instrumentId", cap("admin.manage")],
  ["POST", "/api/admin/instruments/:instrumentId/items", cap("admin.manage")],
  ["PATCH", "/api/admin/instrument-items/:itemId", cap("admin.manage")],
  ["POST", "/api/admin/studies/:studyId/consent-documents", cap("admin.manage")],
  ["PATCH", "/api/admin/consent-documents/:documentId", cap("admin.manage")],
  ["GET", "/api/admin/global-settings", cap("admin.manage")],
  ["PATCH", "/api/admin/global-settings", cap("admin.manage")],
  ["POST", "/api/admin/global-settings/undo", cap("admin.manage")],
  ["GET", "/api/admin/audit", cap("admin.manage")],
  ["GET", "/api/admin/pages", cap("admin.manage")],
  ["POST", "/api/admin/pages", cap("admin.manage")],
  ["PATCH", "/api/admin/pages/:pageId", cap("admin.manage")],
];

export const ROUTE_POLICIES: readonly Entry[] = TABLE.map(([method, path, policy]) => ({ method, path, pattern: compile(path), policy }));

/** Routes an unverified (no MFA yet) staff session may still call, besides public ones. */
export const MFA_EXEMPT_ROUTES = new Set(["POST /api/auth/mfa/enroll", "POST /api/auth/mfa/activate"]);

export function findRoutePolicy(method: string, url: string): Entry | null {
  const path = url.split("?")[0].replace(/\/+$/, "") || "/";
  const upper = method.toUpperCase();
  const lookup = upper === "HEAD" ? "GET" : upper;
  return ROUTE_POLICIES.find((entry) => entry.method === lookup && entry.pattern.test(path)) ?? null;
}
