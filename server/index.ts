import express, { type NextFunction, type Request, type Response } from "express";
import { createServer } from "http";
import type { RowDataPacket } from "mysql2/promise";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import directoryResources from "./data/directory-resources.json";
import demoProvidersData from "../client/src/data/providers.json";
import { ALL_DIRECTORY_LISTINGS, PUBLIC_DIRECTORY_LISTINGS, registerDirectoryRoutes, syncDirectoryListings, toCountyResource, toNavigatorProvider, type ReportStore } from "./directoryListings";
import { hashPassword, validateEmail, validateLogicalAge, validatePassword, verifyPassword } from "./authUtils";
import { COVERED_ZIPS, isCoveredZip } from "./zipAnalytics";
import { buildFieldTestReport, buildSummaryReport, buildZipDemandReport } from "./privacyReports";
import { classifyAuditedRequest, recordAccessAudit } from "./accessAudit";
import { EXPORT_TYPES, canDecideExportRequest, checkExportApproval, parseExportRequest, presentExportRequest, type ExportApprovalRow, type ExportType } from "./exportApprovals";
import { currentBuildId } from "./buildInfo";
import { intakeTextMessage, validateIntakeText } from "../shared/intakeText";
import { canRecordAccessOutcome, createCaseCsv, hasWorkspaceAccess, isCasePriority, isCaseStatus, normalizeClientProfile } from "./workflowRules";
import { ACCESS_BARRIERS, accessOutcomeReportToCsv, buildAccessOutcomeReport, isAccessBarrier, isContactPreference, normalizeHousingStatus, referralFollowUpState, validateAccessOutcome, MIN_CELL_SIZE, type AccessOutcomeInput, type OutcomeSource } from "../shared/accessOutcomes";
import { toOutcomeReportRows, type CaseOutcomeSourceRow, type OutcomeLedgerSourceRow } from "./accessOutcomeReport";
import { buildYellowBookPdf } from "../client/src/lib/yellowbookPdf";
import { emergencyResources } from "./emergencyResources";
import { storageGet, storageGetSignedUrl, storagePut } from "./storage";
import { intakeSignatureGuard, isIntakeDocumentType, registerIntakeFormRoutes } from "./intakeFormRoutes";
import { getDualDatabase } from "./db/dualDatabase";
import { authRepository, clientProfileRepository, directoryRepository } from "./db/repositories";
import { withMySqlTransaction } from "./db/transactions";
import { parseCaseEventInput } from "./caseEvents";
import { decodeEventCursor, encodeEventCursor, parseLimit } from "./pagination";
import { accessTier, canAccessIdentifiedData } from "../shared/accessPolicy";
import { RESEARCHER_FORBIDDEN_MESSAGE, RESEARCH_SECRET_UNAVAILABLE_MESSAGE, isResearchOrExportRoute, isResearchSecretConfigured, isResearcherAllowedRoute, pseudonymousId } from "./researchAccess";
import { DatabaseUnavailableError, getMySqlPool, isDatabaseConfigured, isDatabaseConnectionError, lazyPool } from "./db/pool";
import { loadMigrationFiles, runMigrations } from "./db/migrate";
import { databaseReadiness, ensureDatabaseReady } from "./db/readiness";
import { applyDemoSeed, isDemoSeedEnabled } from "./demoSeed";
import { DatabaseWindowLimiter, createReferralStatusHandler, type LookupDb } from "./referralStatus";
import { isSensitiveLocation, withoutSensitiveLocations } from "../shared/sensitiveLocations";
import { containsLikelyIdentifier } from "../shared/privacyText";
import { ensureSuperAdmin, superAdminAllowlistConfigured } from "./superAdmins";
import { BREAK_GLASS_TTL_MS, INVITE_TTL_MS, LOGIN_LOCKOUT_MS, LOGIN_LOCKOUT_THRESHOLD, PERMISSION_MATRIX, STAFF_ROLE_LABELS, STAFF_SESSION_ABSOLUTE_MS, STAFF_SESSION_IDLE_MS, can, canUseClinicalForm, capabilityScope, isClinicalTeam, isStaffRole, isStaffTeam, legacyAccountFor, legacyStaffRole, validateRoleTeam, type Capability, type StaffRole, type StaffTeam } from "../shared/permissions";
import { CASELOAD_ROLES, DEFAULT_AGENCY_ID, canRespondToHandoff, caseScopeClause, type StaffContext } from "./caseScope";
import { MFA_EXEMPT_ROUTES, findRoutePolicy } from "./routePolicy";
import { MFA_KEY_UNAVAILABLE_MESSAGE, decryptSecret, encryptSecret, generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, hashToken, isMfaConfigured, newOpaqueToken, otpauthUri, verifyTotp } from "./mfa";
import { DEFAULT_BRAND_COLOR, MIN_TEXT_CONTRAST, contrastRatio, formatRatio } from "../shared/contrast";
import { DECLINE_REASONS, HANDOFF_CODE_RELIABILITY, HANDOFF_STATE_LABELS, HANDOFF_TYPE_LABELS, OUTCOME_HANDOFF_STATES, PROVISIONAL_CODE_LABEL, RELIABILITY_GATE, STATE_TIMESTAMP_COLUMN, deriveResearchCode, isHandoffState, isHandoffType, ledgerBarrierFor, mapHandoffState, mapStoredHandoff, parseTransitionInput, planTransitionSteps, type HandoffState, type HandoffType, type TransitionActor, type TransitionInput, type WorkItemKind } from "../shared/handoffs";
import { ACK_ACTION_TARGET, ACK_LINK_ACTIONS, ACK_LINK_TTL_MS, actorKinds, availableActions, buildHandoffPacket, chooseActor, completesWorkItem, isNextStep, isReceiver, presentHandoff, receivingOnPlatform, senderMayConfirm, tryNextAlternates, workItemsForState, type AckLinkAction, type AgencyInfo, type HandoffRow, type PlannedWorkItem, type ProviderRecord } from "./handoffService";
import type { LinkedNotification, NotificationLink } from "../shared/notificationLinks";
import { buildHandoffClosureReport, handoffClosureReportToCsv, parseReportPeriod, type HandoffReportRow } from "./handoffReports";
import { LISTING_REPORT_SELECT, listingReportStatusFilter, presentListingReport, type ListingReportRow } from "./listingReports";
import { isListingReportStatus } from "../shared/directory";
import { interRaterAgreement, parsePathwayAuditInput, pathwayAuditsToCsv, type PathwayAuditRecord } from "../shared/pathwayAudit";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SESSION_COOKIE = "zipshift_session";
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
const CASE_STATUSES = ["new", "in_progress", "pending", "completed", "denied", "closed"] as const;
const CASE_PRIORITIES = ["low", "standard", "high", "urgent"] as const;
const LONGITUDINAL_MILESTONE_TYPES = ["intake", "need_identified", "referral", "aor", "task", "appointment", "encounter", "follow_up", "outcome", "handoff"] as const;
const MILESTONE_STATUSES = ["open", "in_progress", "blocked", "completed", "cancelled"] as const;
const FIELD_TEST_EVENT_TYPES = ["guided_start", "guided_completion", "guided_dropoff", "resource_open", "resource_call", "resource_directions", "resource_website", "resource_share", "resource_save", "before_you_go_open", "directions_handoff", "search_no_results"] as const;
/** Labels for handoff work items (owner's "My day" list and the supervisor's team queue). */
const WORK_ITEM_LABELS: Record<WorkItemKind, string> = {
  acknowledge: "Acknowledge the referral",
  decide: "Accept or decline the referral",
  follow_up_contact: "Check that contact was made",
  follow_up_service: "Check whether service started",
  close_loop: "Close the loop",
  closure_prompt: "30 days: close this referral or record lost contact",
  directory_report: "Check the directory listing",
};

type Role = "client" | "admin" | "researcher";
type SpecialistRole = "intake_specialist" | "medical_specialist" | "peer_support_specialist" | "sud_specialist" | "behavioral_health_specialist" | "residential_care_specialist" | "care_coordinator";
type LongitudinalMilestoneType = typeof LONGITUDINAL_MILESTONE_TYPES[number];
type MilestoneStatus = typeof MILESTONE_STATUSES[number];
const SPECIALIST_ROLES: SpecialistRole[] = ["intake_specialist", "medical_specialist", "peer_support_specialist", "sud_specialist", "behavioral_health_specialist", "residential_care_specialist", "care_coordinator"];
const INTAKE_PACKET_SEEDS = [
  ["residential-admission-packet", "Complete Residential Intake Packet", "Residential admission", "Admission checklist for Adult ASAM Level 3.5 residential intake.", "residential_care_specialist", "00_Complete_Residential_Intake_Packet.pdf", "/forms/intake/00_Complete_Residential_Intake_Packet.pdf", 25],
  ["caloms-admission", "CalOMS Treatment Admission", "SUD admission", "CalOMS admission worksheet for treatment intake; not a complete submission record.", "sud_specialist", "01_CalOMS_Admission.pdf", "/forms/intake/01_CalOMS_Admission.pdf", 2],
  ["tb-screening-consent", "Tuberculosis Screening and Consent", "Clinical screening", "Residential SUD symptom and exposure screening consent.", "medical_specialist", "02_TB_Screening_Consent.pdf", "/forms/intake/02_TB_Screening_Consent.pdf", 2],
  ["asam-medical-necessity", "ASAM and Medical Necessity Summary", "SUD admission", "Six-dimension summary for use with the full current assessment and authorization workflow.", "sud_specialist", "03_ASAM_Medical_Necessity.pdf", "/forms/intake/03_ASAM_Medical_Necessity.pdf", 3],
  ["bhrs-materials-acknowledgment", "Beneficiary Materials Acknowledgment", "Client rights", "Stanislaus County BHRS materials offered, provided, declined, or marked N/A.", "intake_specialist", "04_BHRS_Materials_Acknowledgment.pdf", "/forms/intake/04_BHRS_Materials_Acknowledgment.pdf", 2],
  ["42-cfr-part-2-provider-consent", "42 CFR Part 2 Provider Consent", "SUD consent", "Provider consent to disclose substance-use-disorder treatment information.", "sud_specialist", "42-CFR-Part-II-Provider-Consent-Form_DC_v2_Fillable.pdf", "/forms/intake/42-CFR-Part-II-Provider-Consent-Form_DC_v2_Fillable.pdf", 3],
  ["california-hipaa-medical-release", "California HIPAA Medical Release", "Medical release", "California authorization for use or disclosure of health information.", "medical_specialist", "California-HIPAA-Medical-Release-Form.pdf", "/forms/intake/California-HIPAA-Medical-Release-Form.pdf", 6],
  ["dhcs-6236", "DHCS 6236 Protected Health Information Authorization", "Medi-Cal authorization", "DHCS authorization for release of protected health information.", "medical_specialist", "DHCS_6236.pdf", "/forms/intake/DHCS_6236.pdf", 7],
  ["adult-biopsychosocial-assessment", "Adult Biopsychosocial Assessment", "Behavioral health", "Adult assessment for treatment goals, history, and clinical intake.", "behavioral_health_specialist", "adult_assessment.pdf", "/forms/intake/adult_assessment.pdf", 9],
  ["cdph-6247", "CDPH 6247 Personal Information Authorization", "Privacy authorization", "California Department of Public Health authorization for use and disclosure of personal information.", "care_coordinator", "cdph6247.pdf", "/forms/intake/cdph6247.pdf", 4],
] as const;
type CaseStatus = (typeof CASE_STATUSES)[number];
type CasePriority = (typeof CASE_PRIORITIES)[number];
type GlobalEditorSettings = {
  brandColor: string;
  accentColor: string;
  surfaceColor: string;
  textScale: number;
  radiusScale: number;
  sidebarDefaultCollapsed: boolean;
};
type StudyStatus = "draft" | "active" | "paused" | "archived";
type ProtocolStatus = "draft" | "active" | "retired";
type ConsentStatus = "draft" | "active" | "retired";
type ConsentPurpose = "research_participation" | "data_use" | "contact" | "future_use";
type ConsentDecision = "granted" | "declined" | "withdrawn";
type DictionaryStatus = "draft" | "active" | "retired";
type VariableDataType = "text" | "integer" | "decimal" | "boolean" | "date" | "datetime" | "single_select" | "multi_select";
type VariableRole = "identifier" | "exposure" | "outcome" | "covariate" | "measure" | "metadata";
type InstrumentStatus = "draft" | "active" | "retired";
type InstrumentMode = "form" | "interview" | "self_report" | "import";
type ResponseType = "text" | "number" | "date" | "boolean" | "single_select" | "multi_select" | "likert" | "note";
const DEFAULT_GLOBAL_EDITOR_SETTINGS: GlobalEditorSettings = {
  // #0d8077 is 4.80:1 on white; the old #159d92 (3.35:1) stays as decorative brand-bright only.
  brandColor: DEFAULT_BRAND_COLOR,
  accentColor: "#0d8077",
  surfaceColor: "#f7f9fc",
  textScale: 1,
  radiusScale: 1,
  sidebarDefaultCollapsed: false,
};

interface AppUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  specialistRole?: SpecialistRole | null;
}

interface SessionContext {
  id: string;
  expiresAt: number;
  user: AppUser;
  /** Staff role, agency and team from staff_memberships (or the legacy default mapping); null for clients. */
  staff: StaffContext | null;
  /** Staff sessions must pass TOTP (or a recovery code) before any staff route opens. */
  mfaVerified: boolean;
}

interface DirectoryRecord {
  sourceId: string;
  name: string;
  category: string;
  city: string;
  zip: string | null;
  address: string | null;
  phone: string | null;
  verified: boolean;
  transitBurden: string | null;
  requiredDocs: string[];
  latitude: number | null;
  longitude: number | null;
  intakeNotes: string | null;
  accessOutcome: string | null;
  serviceNotes: string | null;
  source: string;
}

interface NavigatorProvider {
  record_id: string;
  org_name: string;
  program_name?: string;
  city: string;
  address: string;
  phone: string;
  service_category: string;
  hours?: string;
  verification_status?: string;
  [key: string]: unknown;
}

// Resolved lazily: nothing connects until a request needs the database, and an
// unconfigured database surfaces as a 503 instead of a crash at import time.
const db = lazyPool;

/**
 * Navigator records. The public finder reads the researched directory (public sources,
 * not staff-verified). The 40 fictional sample records in client/src/data/providers.json
 * are served only behind DEMO_SEED=1, clearly marked as samples.
 */
const providersData: Array<Record<string, unknown>> = isDemoSeedEnabled()
  ? (demoProvidersData as Array<Record<string, unknown>>)
  : ALL_DIRECTORY_LISTINGS.map(toNavigatorProvider);

function now() {
  return Date.now();
}
function isSpecialistRole(value: unknown): value is SpecialistRole { return typeof value === "string" && SPECIALIST_ROLES.includes(value as SpecialistRole); }

function parseCookies(header?: string) {
  return Object.fromEntries(
    (header || "")
      .split(";")
      .map((entry) => entry.trim().split(/=(.*)/))
      .filter(([key]) => key)
      .map(([key, value]) => [key, decodeURIComponent(value || "")])
  );
}

function userFromRow(row: RowDataPacket): AppUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role as Role,
    specialistRole: row.specialist_role || null,
  };
}

const SESSION_CACHE = Symbol("zipshiftSession");
type SessionCachedRequest = Request & { [SESSION_CACHE]?: SessionContext | null };

async function getSession(req: Request): Promise<SessionContext | null> {
  const cached = req as SessionCachedRequest;
  if (SESSION_CACHE in cached) return cached[SESSION_CACHE] ?? null;
  const session = await loadSession(req);
  cached[SESSION_CACHE] = session;
  return session;
}

async function loadSession(req: Request): Promise<SessionContext | null> {
  const cookies = parseCookies(req.headers.cookie);
  const sessionId = cookies[SESSION_COOKIE] || (req.headers["x-session-id"] as string | undefined);
  if (!sessionId) return null;

  const currentTime = now();
  const row = await authRepository.getSession(sessionId, currentTime);
  if (!row) return null;
  const user: AppUser = {
    id: row.user_id,
    email: row.email,
    displayName: row.display_name,
    role: row.role as Role,
    specialistRole: (row.specialist_role as SpecialistRole | null) || null,
  };
  const isStaff = user.role !== "client";
  if (isStaff) {
    // Staff sessions: 12 h absolute and 30 min idle, whatever expires_at an older session carries.
    const createdAt = row.created_at === undefined || row.created_at === null ? null : Number(row.created_at);
    const lastSeen = row.last_seen_at === undefined || row.last_seen_at === null ? createdAt : Number(row.last_seen_at);
    const expired = (createdAt !== null && currentTime - createdAt > STAFF_SESSION_ABSOLUTE_MS) || (lastSeen !== null && currentTime - lastSeen > STAFF_SESSION_IDLE_MS);
    if (expired) {
      await db.execute("DELETE FROM app_sessions WHERE id = ?", [row.id]);
      return null;
    }
    if (lastSeen === null || currentTime - lastSeen > 60_000) await db.execute("UPDATE app_sessions SET last_seen_at = ? WHERE id = ?", [currentTime, row.id]);
  }
  return {
    id: row.id,
    expiresAt: Number(row.expires_at),
    user,
    staff: isStaff ? await loadStaffContext(user) : null,
    mfaVerified: !isStaff || Boolean(row.mfa_verified_at),
  };
}

/** The staff member's active membership, or the safe legacy mapping when none exists yet. */
async function loadStaffContext(user: AppUser): Promise<StaffContext | null> {
  const [rows] = await db.query<RowDataPacket[]>("SELECT id, agency_id, role, team FROM staff_memberships WHERE user_id = ? AND is_active = TRUE ORDER BY created_at ASC LIMIT 1", [user.id]);
  const membership = rows[0];
  if (membership && isStaffRole(membership.role)) {
    return { userId: user.id, role: membership.role, agencyId: String(membership.agency_id), team: (membership.team as StaffTeam | null) || null, membershipId: String(membership.id) };
  }
  const role = legacyStaffRole(user);
  return role ? { userId: user.id, role, agencyId: DEFAULT_AGENCY_ID, team: (user.specialistRole as StaffTeam | null) || null, membershipId: null } : null;
}

function staffCapabilities(staff: StaffContext | null): Capability[] {
  return staff ? (Object.keys(PERMISSION_MATRIX[staff.role]) as Capability[]) : [];
}

/** Secure cookies everywhere except local development over plain http. */
function useSecureCookies() {
  return process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL) || process.env.COOKIE_SECURE === "1";
}

function sendSessionCookie(res: Response, sessionId: string, maxAge = SESSION_DURATION_MS) {
  res.cookie(SESSION_COOKIE, sessionId, {
    httpOnly: true,
    sameSite: "lax",
    secure: useSecureCookies(),
    maxAge,
    path: "/",
  });
}

/** Clients keep 7-day sessions; staff get 12 h absolute (30 min idle is enforced on load). */
async function startSession(res: Response, userId: string, options: { staff?: boolean; mfaVerified?: boolean } = {}) {
  const sessionId = randomBytes(32).toString("hex");
  const createdAt = now();
  const duration = options.staff ? STAFF_SESSION_ABSOLUTE_MS : SESSION_DURATION_MS;
  await db.execute(
    "INSERT INTO app_sessions (id, user_id, expires_at, created_at, last_seen_at, mfa_verified_at, is_staff) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [sessionId, userId, createdAt + duration, createdAt, createdAt, options.staff && options.mfaVerified ? createdAt : null, Boolean(options.staff)]
  );
  sendSessionCookie(res, sessionId, duration);
}

async function requireSession(req: Request, res: Response): Promise<SessionContext | null> {
  const session = await getSession(req);
  if (!session) {
    res.status(401).json({ error: "Sign in is required." });
    return null;
  }
  return session;
}

async function requireRole(req: Request, res: Response, roles: Role[]): Promise<SessionContext | null> {
  const session = await requireSession(req, res);
  if (!session) return null;
  if (!hasWorkspaceAccess(session.user.role, roles)) {
    res.status(403).json({ error: "You do not have permission to access this workspace." });
    return null;
  }
  return session;
}

/**
 * Client-identifying referral data (names, contact details, DOB, notes,
 * addresses, case numbers) and every referral write: administrators and
 * care-team staff only. Research-only accounts get 403.
 */
async function requireIdentifiedStaff(req: Request, res: Response): Promise<SessionContext | null> {
  const session = await requireRole(req, res, ["admin", "researcher"]);
  if (!session) return null;
  if (!canAccessIdentifiedData(session.user)) {
    res.status(403).json({ error: RESEARCHER_FORBIDDEN_MESSAGE });
    return null;
  }
  return session;
}

/** Records who exported what into the admin audit log. Details never carry client identifiers. */
async function recordExportAudit(session: SessionContext, exportType: string, details: { identified: boolean; rowCount?: number; targetId?: string | null; filters?: Record<string, unknown> }) {
  await recordAdminAudit(session.user.id, "DATA_EXPORTED", "export", details.targetId ?? exportType, {
    exportType,
    identified: details.identified,
    actorRole: session.user.role,
    accessTier: accessTier(session.user),
    rowCount: details.rowCount ?? null,
    filters: details.filters || {},
  });
}

async function canAccessCase(session: SessionContext, caseId: string, action: "read" | "write") {
  if (session.user.role === "client") {
    const [rows] = await db.query<RowDataPacket[]>("SELECT id, client_id FROM referral_cases WHERE id = ? LIMIT 1", [caseId]);
    return Boolean(rows[0]) && rows[0].client_id === session.user.id;
  }
  if (!canAccessIdentifiedData(session.user)) return false;
  return Boolean(await findScopedCase(session, caseId, action === "read" ? "case.view" : "case.update"));
}

/** The case row when it is inside the caller's scope for `capability`, else null (never reveals existence). */
async function findScopedCase(session: SessionContext, caseId: string, capability: Capability): Promise<RowDataPacket | null> {
  if (typeof caseId !== "string" || !caseId) return null;
  const scope = caseScopeClause(session.staff, capability, "c", now());
  const [rows] = await db.query<RowDataPacket[]>(`SELECT c.id, c.agency_id, c.assigned_to, c.status, c.created_at, c.housing_status, c.sdoh_consent FROM referral_cases c WHERE c.id = ? AND ${scope.sql} LIMIT 1`, [caseId, ...scope.params]);
  return rows[0] || null;
}

/** Sends 404 and returns null when the case is outside the caller's scope. */
async function requireScopedCase(session: SessionContext, res: Response, caseId: string, capability: Capability, notFound = "Case not found.") {
  const row = await findScopedCase(session, caseId, capability);
  if (!row) res.status(404).json({ error: notFound });
  return row;
}

/** Resolves a child record (file, milestone, task, document, encounter) to its case, then scopes it. */
async function requireScopedChild(session: SessionContext, res: Response, table: string, id: string, capability: Capability, notFound: string) {
  const [rows] = await db.query<RowDataPacket[]>(`SELECT case_id FROM ${table} WHERE id = ? LIMIT 1`, [id]);
  if (!rows[0]) {
    res.status(404).json({ error: notFound });
    return null;
  }
  return requireScopedCase(session, res, String(rows[0].case_id), capability, notFound);
}

/** Case scope as a SQL fragment for list queries. */
function scopeFor(session: SessionContext, capability: Capability, alias = "c") {
  return caseScopeClause(session.staff, capability, alias, now());
}

/** Clinical forms (ASAM, PHQ-9, TB, Part 2, medical releases) belong to clinical specialists on that team. */
function clinicalFormAllowed(session: SessionContext, itemTeam: unknown) {
  if (!isClinicalTeam(itemTeam)) return true;
  return canUseClinicalForm({ role: session.staff?.role, team: session.staff?.team }, String(itemTeam));
}

/** Non-clinical packets with a team: that team, or a supervisor. */
function teamFormAllowed(session: SessionContext, itemTeam: unknown) {
  if (!itemTeam) return true;
  if (isClinicalTeam(itemTeam)) return clinicalFormAllowed(session, itemTeam);
  return session.staff?.role === "supervisor" || session.staff?.team === itemTeam || session.staff?.team === "care_coordinator";
}

const CLINICAL_FORM_FORBIDDEN = "Clinical forms are limited to clinical specialists on the owning team.";

async function hasStudyAccess(session: SessionContext, studyId: string) {
  const [rows] = await db.query<RowDataPacket[]>(
    session.user.role === "admin"
      ? "SELECT id FROM studies WHERE id = ? LIMIT 1"
      : "SELECT s.id FROM studies s JOIN study_memberships m ON m.study_id = s.id AND m.user_id = ? AND m.is_active = TRUE WHERE s.id = ? LIMIT 1",
    session.user.role === "admin" ? [studyId] : [session.user.id, studyId]
  );
  return Boolean(rows[0]);
}

async function requireCareTeam(req: Request, res: Response): Promise<SessionContext | null> {
  return requireIdentifiedStaff(req, res);
}

function resolveCareTeam(session: SessionContext, requested: unknown): SpecialistRole {
  const requestedTeam = typeof requested === "string" && isSpecialistRole(requested) ? requested : null;
  if (session.user.role === "admin" && requestedTeam) return requestedTeam;
  return session.user.specialistRole || requestedTeam || "care_coordinator";
}

function hasMilestonePermission(session: SessionContext, assignedTeam: SpecialistRole, action: "read" | "write" | "complete" | "cancel") {
  if (session.user.role === "admin") return true;
  if (session.user.role === "researcher") return action === "read";
  if (!session.user.specialistRole) return false;
  if (session.user.specialistRole === "care_coordinator") return true;
  return session.user.specialistRole === assignedTeam;
}

async function syncCaseMilestone({ caseId, actorUserId, actorRole, milestoneType, assignedTeam, title, summary, status, source }: { caseId: string; actorUserId: string; actorRole: string; milestoneType: LongitudinalMilestoneType; assignedTeam: SpecialistRole; title: string; summary?: string; status: MilestoneStatus; source?: Record<string, unknown> }) {
  const [rows] = await db.query<RowDataPacket[]>("SELECT id, status, title, summary, metadata_json FROM case_milestones WHERE case_id = ? AND milestone_type = ? AND assigned_team = ? ORDER BY created_at DESC LIMIT 1", [caseId, milestoneType, assignedTeam]);
  const timestamp = now();
  if (!rows[0]) {
    const milestoneId = randomUUID();
    await db.execute("INSERT INTO case_milestones (id, case_id, milestone_type, status, assigned_team, title, summary, metadata_json, created_by, created_at, updated_by, updated_at, completed_by, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [milestoneId, caseId, milestoneType, status, assignedTeam, title.slice(0, 180), summary?.slice(0, 4000) || null, JSON.stringify({ source: source || {}, automatic: true }), actorUserId, timestamp, actorUserId, timestamp, status === "completed" ? actorUserId : null, status === "completed" ? timestamp : null]);
    await db.execute("INSERT INTO case_milestone_audit_events (id, milestone_id, case_id, actor_user_id, actor_role, action, previous_status, next_status, details_json, created_at) VALUES (?, ?, ?, ?, ?, 'MILESTONE_AUTO_SYNCED', NULL, ?, ?, ?)", [randomUUID(), milestoneId, caseId, actorUserId, actorRole, status, JSON.stringify({ automatic: true, milestoneType, assignedTeam, source: source || {} }), timestamp]);
    return milestoneId;
  }
  if (["completed", "cancelled"].includes(String(rows[0].status)) || rows[0].status === status) return rows[0].id as string;
  await db.execute("UPDATE case_milestones SET status = ?, title = ?, summary = ?, metadata_json = ?, updated_by = ?, updated_at = ?, completed_by = ?, completed_at = ? WHERE id = ?", [status, title.slice(0, 180), summary?.slice(0, 4000) || rows[0].summary || null, JSON.stringify({ ...parseJson<Record<string, unknown>>(rows[0].metadata_json, {}), source: source || {}, automatic: true }), actorUserId, timestamp, status === "completed" ? actorUserId : null, status === "completed" ? timestamp : null, rows[0].id]);
  await db.execute("INSERT INTO case_milestone_audit_events (id, milestone_id, case_id, actor_user_id, actor_role, action, previous_status, next_status, details_json, created_at) VALUES (?, ?, ?, ?, ?, 'MILESTONE_AUTO_SYNCED', ?, ?, ?, ?)", [randomUUID(), rows[0].id, caseId, actorUserId, actorRole, rows[0].status, status, JSON.stringify({ automatic: true, milestoneType, assignedTeam, source: source || {} }), timestamp]);
  return rows[0].id as string;
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (!value) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

const STUDY_STATUSES: StudyStatus[] = ["draft", "active", "paused", "archived"];
const PROTOCOL_STATUSES: ProtocolStatus[] = ["draft", "active", "retired"];
const CONSENT_STATUSES: ConsentStatus[] = ["draft", "active", "retired"];
const CONSENT_PURPOSES: ConsentPurpose[] = ["research_participation", "data_use", "contact", "future_use"];
const CONSENT_DECISIONS: ConsentDecision[] = ["granted", "declined", "withdrawn"];
const DICTIONARY_STATUSES: DictionaryStatus[] = ["draft", "active", "retired"];
const VARIABLE_DATA_TYPES: VariableDataType[] = ["text", "integer", "decimal", "boolean", "date", "datetime", "single_select", "multi_select"];
const VARIABLE_ROLES: VariableRole[] = ["identifier", "exposure", "outcome", "covariate", "measure", "metadata"];
const INSTRUMENT_STATUSES: InstrumentStatus[] = ["draft", "active", "retired"];
const INSTRUMENT_MODES: InstrumentMode[] = ["form", "interview", "self_report", "import"];
const RESPONSE_TYPES: ResponseType[] = ["text", "number", "date", "boolean", "single_select", "multi_select", "likert", "note"];

/** Checks a study/configuration key against the lowercase identifier format. */
export function isSafeKey(value: unknown): value is string { return typeof value === "string" && /^[a-z0-9][a-z0-9_-]{2,79}$/.test(value); }
function isStudyStatus(value: unknown): value is StudyStatus { return typeof value === "string" && STUDY_STATUSES.includes(value as StudyStatus); }
function isProtocolStatus(value: unknown): value is ProtocolStatus { return typeof value === "string" && PROTOCOL_STATUSES.includes(value as ProtocolStatus); }
function isConsentStatus(value: unknown): value is ConsentStatus { return typeof value === "string" && CONSENT_STATUSES.includes(value as ConsentStatus); }
function isConsentPurpose(value: unknown): value is ConsentPurpose { return typeof value === "string" && CONSENT_PURPOSES.includes(value as ConsentPurpose); }
function isConsentDecision(value: unknown): value is ConsentDecision { return typeof value === "string" && CONSENT_DECISIONS.includes(value as ConsentDecision); }
function isDictionaryStatus(value: unknown): value is DictionaryStatus { return typeof value === "string" && DICTIONARY_STATUSES.includes(value as DictionaryStatus); }
function isVariableDataType(value: unknown): value is VariableDataType { return typeof value === "string" && VARIABLE_DATA_TYPES.includes(value as VariableDataType); }
function isVariableRole(value: unknown): value is VariableRole { return typeof value === "string" && VARIABLE_ROLES.includes(value as VariableRole); }
function isInstrumentStatus(value: unknown): value is InstrumentStatus { return typeof value === "string" && INSTRUMENT_STATUSES.includes(value as InstrumentStatus); }
function isInstrumentMode(value: unknown): value is InstrumentMode { return typeof value === "string" && INSTRUMENT_MODES.includes(value as InstrumentMode); }
function isResponseType(value: unknown): value is ResponseType { return typeof value === "string" && RESPONSE_TYPES.includes(value as ResponseType); }
/** Normalizes an optional bounded list of primitive research values. */
export function normalizeResearchValueList(value: unknown): Array<string | number | boolean> | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 100) return null;
  return value.every((item) => typeof item === "string" || typeof item === "number" || typeof item === "boolean") ? value : null;
}
function nullableDate(value: unknown): string | null | undefined { return value === undefined ? undefined : typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null; }

/** Validates and clamps editor settings, falling back to defaults for invalid values. */
export function normalizeGlobalEditorSettings(input: Partial<GlobalEditorSettings>): GlobalEditorSettings {
  const hex = (value: unknown, fallback: string) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  const scale = (value: unknown, fallback: number, min: number, max: number) => typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
  const brand = hex(input.brandColor, DEFAULT_GLOBAL_EDITOR_SETTINGS.brandColor);
  return {
    // A stored brand colour that fails 4.5:1 on white is never served; the default is.
    brandColor: (contrastRatio(brand) ?? 0) >= MIN_TEXT_CONTRAST ? brand : DEFAULT_GLOBAL_EDITOR_SETTINGS.brandColor,
    accentColor: hex(input.accentColor, DEFAULT_GLOBAL_EDITOR_SETTINGS.accentColor),
    surfaceColor: hex(input.surfaceColor, DEFAULT_GLOBAL_EDITOR_SETTINGS.surfaceColor),
    textScale: scale(input.textScale, DEFAULT_GLOBAL_EDITOR_SETTINGS.textScale, 0.9, 1.2),
    radiusScale: scale(input.radiusScale, DEFAULT_GLOBAL_EDITOR_SETTINGS.radiusScale, 0.75, 1.25),
    sidebarDefaultCollapsed: typeof input.sidebarDefaultCollapsed === "boolean" ? input.sidebarDefaultCollapsed : DEFAULT_GLOBAL_EDITOR_SETTINGS.sidebarDefaultCollapsed,
  };
}

/**
 * Rejects a custom brand colour under 4.5:1 against #ffffff (white text sits on it
 * and it is used as text on white). Returns the error to send with a 400, or null.
 */
export function brandColorContrastError(value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) return "Brand color must be a #rrggbb hex color.";
  const ratio = contrastRatio(value) ?? 0;
  if (ratio >= MIN_TEXT_CONTRAST) return null;
  return `Brand color ${value} has a contrast ratio of ${formatRatio(ratio)} against white; at least ${MIN_TEXT_CONTRAST}:1 is required.`;
}

async function readGlobalEditorSettings(): Promise<GlobalEditorSettings> {
  const [rows] = await db.query<RowDataPacket[]>("SELECT setting_key, value_json FROM admin_global_settings");
  const stored = Object.fromEntries(rows.map((row) => [row.setting_key, parseJson(row.value_json, null)]));
  return normalizeGlobalEditorSettings({ ...DEFAULT_GLOBAL_EDITOR_SETTINGS, ...stored });
}

async function recordAdminAudit(actorUserId: string, action: string, targetType: string, targetId: string | null, details: Record<string, unknown> = {}) {
  await db.execute(
    "INSERT INTO admin_audit_log (id, actor_user_id, action, target_type, target_id, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [randomUUID(), actorUserId, action, targetType, targetId, JSON.stringify(details), now()]
  );
}

function compact(value: string | null | undefined) {
  return (value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function findCanonicalProvider(record: DirectoryRecord): NavigatorProvider | null {
  const normalizedPhone = compact(record.phone);
  const normalizedAddress = compact(record.address);
  const normalizedName = compact(record.name);
  const candidates = providersData as NavigatorProvider[];
  return candidates.find((provider) => {
    const samePhone = normalizedPhone.length >= 7 && normalizedPhone === compact(provider.phone);
    const sameAddress = normalizedAddress.length >= 8 && normalizedAddress === compact(provider.address);
    const providerName = compact(provider.org_name);
    const sameName = normalizedName.length >= 8 && (normalizedName === providerName || normalizedName.includes(providerName) || providerName.includes(normalizedName));
    return samePhone || sameName || (sameAddress && sameName);
  }) || null;
}

function normalizeCase(row: RowDataPacket) {
  return {
    id: row.id,
    caseNumber: row.case_number,
    clientName: row.client_name || "Client not yet linked",
    clientEmail: row.client_email || null,
    providerId: row.provider_id || null,
    studyId: row.study_id || null,
    protocolVersionId: row.protocol_version_id || null,
    serviceCategory: row.service_category,
    status: row.status,
    priority: row.priority,
    assignedTo: row.assigned_name || null,
    assignedToId: row.assigned_to || null,
    intake: parseJson<Record<string, unknown>>(row.intake_json, {}),
    resolutionNotes: row.resolution_notes || "",
    housingStatus: row.housing_status || null,
    sdohConsent: Boolean(row.sdoh_consent),
    contactPreference: row.contact_preference || null,
    accessOutcome: row.access_outcome || null,
    connectedAt: row.connected_at ? Number(row.connected_at) : null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    closedAt: row.closed_at ? Number(row.closed_at) : null,
  };
}

function normalizeStudy(row: RowDataPacket) {
  return {
    id: row.id,
    studyKey: row.study_key,
    title: row.title,
    description: row.description || "",
    status: row.status as StudyStatus,
    protocolVersion: row.protocol_version,
    ownerUserId: row.owner_user_id || null,
    ownerName: row.owner_name || null,
    startDate: row.start_date || null,
    endDate: row.end_date || null,
    createdBy: row.created_by,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    memberCount: row.member_count === undefined ? undefined : Number(row.member_count),
    protocolCount: row.protocol_count === undefined ? undefined : Number(row.protocol_count),
    consentDocumentCount: row.consent_document_count === undefined ? undefined : Number(row.consent_document_count),
  };
}

function normalizeProtocol(row: RowDataPacket) {
  return { id: row.id, studyId: row.study_id, version: row.version, title: row.title, summary: parseJson<Record<string, unknown>>(row.summary_json, {}), status: row.status as ProtocolStatus, effectiveAt: row.effective_at ? Number(row.effective_at) : null, createdBy: row.created_by, createdByName: row.created_by_name || null, createdAt: Number(row.created_at) };
}

function normalizeConsentDocument(row: RowDataPacket) {
  return { id: row.id, studyId: row.study_id, purpose: row.purpose as ConsentPurpose, version: row.version, language: row.language, title: row.title, body: row.body, status: row.status as ConsentStatus, effectiveAt: row.effective_at ? Number(row.effective_at) : null, createdBy: row.created_by, createdByName: row.created_by_name || null, createdAt: Number(row.created_at), decision: row.decision || null, decidedAt: row.decided_at ? Number(row.decided_at) : null, withdrawnAt: row.withdrawn_at ? Number(row.withdrawn_at) : null };
}

function normalizeDictionary(row: RowDataPacket) {
  return { id: row.id, studyId: row.study_id, version: row.version, title: row.title, description: row.description || "", status: row.status as DictionaryStatus, createdBy: row.created_by, createdByName: row.created_by_name || null, createdAt: Number(row.created_at), variableCount: row.variable_count === undefined ? undefined : Number(row.variable_count) };
}

function normalizeVariable(row: RowDataPacket) {
  return { id: row.id, dictionaryVersionId: row.dictionary_version_id, variableKey: row.variable_key, label: row.label, description: row.description || "", dataType: row.data_type as VariableDataType, variableRole: row.variable_role as VariableRole, unit: row.unit || "", permissibleValues: parseJson<unknown[]>(row.permissible_values_json, []), sourceField: row.source_field || "", isRequired: Boolean(row.is_required), isSensitive: Boolean(row.is_sensitive), isDerived: Boolean(row.is_derived), displayOrder: Number(row.display_order) };
}

function normalizeInstrument(row: RowDataPacket) {
  return { id: row.id, studyId: row.study_id, instrumentKey: row.instrument_key, version: row.version, title: row.title, purpose: row.purpose || "", scoringRules: parseJson<Record<string, unknown>>(row.scoring_rules_json, {}), status: row.status as InstrumentStatus, mode: row.mode as InstrumentMode, createdBy: row.created_by, createdByName: row.created_by_name || null, createdAt: Number(row.created_at), itemCount: row.item_count === undefined ? undefined : Number(row.item_count) };
}

function normalizeInstrumentItem(row: RowDataPacket) {
  return { id: row.id, instrumentId: row.instrument_id, variableId: row.variable_id || null, itemKey: row.item_key, itemOrder: Number(row.item_order), prompt: row.prompt, responseType: row.response_type as ResponseType, config: parseJson<Record<string, unknown>>(row.config_json, {}), isRequired: Boolean(row.is_required), variableKey: row.variable_key || null, variableLabel: row.variable_label || null };
}

function normalizeYellowBook(row: RowDataPacket) {
  return {
    id: row.id,
    caseId: row.case_id,
    caseNumber: row.case_number || "",
    patientName: row.patient_name || "Client record",
    chiefComplaint: row.chief_complaint || "",
    narrative: row.narrative || "",
    encounterStatus: row.encounter_status || "active",
    privacyMode: Boolean(row.privacy_mode),
    encounter: parseJson<Record<string, string>>(row.encounter_json, { question: "What would make the next 72 hours safer or more stable?", response: "", barriers: "" }),
    plan: parseJson<Record<string, string>>(row.plan_json, { immediate: "", followUp: "", referral: "" }),
    updatedAt: Number(row.updated_at),
    updatedByRole: row.updated_by_role || null,
  };
}

async function importDirectoryOnce() {
  const records = directoryResources as DirectoryRecord[];
  // Skip the per-record upserts on cold starts once every bundled record is present.
  const [countRows] = await db.query<RowDataPacket[]>(`SELECT COUNT(*) AS count FROM directory_resources WHERE source_id IN (${records.map(() => "?").join(", ")})`, records.map((record) => record.sourceId));
  if (Number(countRows[0]?.count || 0) >= records.length) return;
  const importedAt = now();
  for (const record of directoryResources as DirectoryRecord[]) {
    const canonicalProvider = findCanonicalProvider(record);
    await db.execute(
      `INSERT IGNORE INTO directory_resources
       (id, source_id, canonical_provider_id, name, category, city, zip, address, phone, verified, transit_burden,
        required_docs_json, latitude, longitude, intake_notes, access_outcome, service_notes, source, imported_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        randomUUID(), record.sourceId, canonicalProvider?.record_id || null, record.name, record.category, record.city, record.zip, record.address,
        record.phone, record.verified, record.transitBurden, JSON.stringify(record.requiredDocs),
        record.latitude, record.longitude, record.intakeNotes, record.accessOutcome, record.serviceNotes,
        record.source, importedAt,
      ]
    );
    await db.execute("UPDATE directory_resources SET canonical_provider_id = ? WHERE source_id = ?", [canonicalProvider?.record_id || null, record.sourceId]);
  }
}

async function seedIntakePacketLibrary() {
  const [countRows] = await db.query<RowDataPacket[]>(`SELECT COUNT(*) AS count FROM intake_packet_forms WHERE slug IN (${INTAKE_PACKET_SEEDS.map(() => "?").join(", ")}) AND storage_url IN (${INTAKE_PACKET_SEEDS.map(() => "?").join(", ")})`, [...INTAKE_PACKET_SEEDS.map((seed) => seed[0]), ...INTAKE_PACKET_SEEDS.map((seed) => seed[6])]);
  if (Number(countRows[0]?.count || 0) >= INTAKE_PACKET_SEEDS.length) return;
  const timestamp = now();
  for (const [slug, title, category, description, requiredRole, fileName, storageUrl, pageCount] of INTAKE_PACKET_SEEDS) {
    await db.execute(
      `INSERT INTO intake_packet_forms (id, slug, title, category, description, required_role, source_file_name, storage_url, page_count, official_notice, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE, ?, ?)
       ON DUPLICATE KEY UPDATE title = VALUES(title), category = VALUES(category), description = VALUES(description), required_role = VALUES(required_role), source_file_name = VALUES(source_file_name), storage_url = VALUES(storage_url), page_count = VALUES(page_count), updated_at = VALUES(updated_at)`,
      [randomUUID(), slug, title, category, description, requiredRole, fileName, storageUrl, pageCount, "Official source PDF supplied by the user. Preserve the original form and follow current organizational, county, state, and federal policy.", timestamp, timestamp]
    );
  }
}

const LOCKED_MESSAGE = "Too many failed sign-in attempts. Try again in 15 minutes.";
const MFA_CHALLENGE_TTL_MS = 5 * 60 * 1000;

/** Counts a failed password or MFA code; the fifth in a row locks the account for 15 minutes. */
async function recordFailedSignIn(userId: string) {
  const timestamp = now();
  await db.execute(
    // MySQL applies SET assignments left to right, so locked_until must read the old count first.
    "UPDATE app_users SET locked_until = CASE WHEN failed_login_count + 1 >= ? THEN ? ELSE locked_until END, failed_login_count = CASE WHEN failed_login_count + 1 >= ? THEN 0 ELSE failed_login_count + 1 END WHERE id = ?",
    [LOGIN_LOCKOUT_THRESHOLD, timestamp + LOGIN_LOCKOUT_MS, LOGIN_LOCKOUT_THRESHOLD, userId]
  );
}

async function clearFailedSignIns(userId: string) {
  await db.execute("UPDATE app_users SET failed_login_count = 0, locked_until = NULL WHERE id = ? AND (failed_login_count <> 0 OR locked_until IS NOT NULL)", [userId]);
}

/** ADMIN_BOOTSTRAP_TOKEN gates first-admin setup; it lives only in the deployment environment. */
function bootstrapTokenConfigured() {
  return (process.env.ADMIN_BOOTSTRAP_TOKEN || "").length >= 32;
}

function bootstrapTokenMatches(presented: unknown) {
  if (!bootstrapTokenConfigured() || typeof presented !== "string" || !presented) return false;
  const expected = createHash("sha256").update(process.env.ADMIN_BOOTSTRAP_TOKEN as string).digest();
  const actual = createHash("sha256").update(presented).digest();
  return timingSafeEqual(expected, actual);
}

async function hasAdmin() {
  const [rows] = await db.query<RowDataPacket[]>("SELECT COUNT(*) AS count FROM app_users WHERE role = 'admin' AND is_active = TRUE");
  return Number(rows[0]?.count || 0) > 0;
}

/** What a case-created event records about the intake: no name, phone or free text. */
function intakeEventSummary(intake: Record<string, unknown>) {
  return {
    needs: Array.isArray(intake.needs) ? intake.needs.map(String).slice(0, 12) : [],
    consent: Boolean(intake.consent),
    hasName: Boolean(intake.name),
    hasPhone: Boolean(intake.phone),
    hasSituation: Boolean(intake.situation),
    handoff: Boolean(intake.handoff),
  };
}

async function createCase({
  clientId,
  providerId,
  studyId,
  protocolVersionId,
  serviceCategory,
  priority = "standard",
  intake,
  eventType = "CONTACT_WEBFORM_SUBMIT",
  housingStatus = null,
  sdohConsent = false,
  contactPreference = null,
}: {
  clientId?: string | null;
  providerId?: string | null;
  studyId?: string | null;
  protocolVersionId?: string | null;
  serviceCategory: string;
  priority?: CasePriority;
  intake: Record<string, unknown>;
  eventType?: string;
  housingStatus?: string | null;
  sdohConsent?: boolean;
  contactPreference?: string | null;
}) {
  const id = randomUUID();
  const createdAt = now();
  const caseNumber = `CASE-${new Date(createdAt).getFullYear()}-${randomBytes(3).toString("hex").toUpperCase()}`;
  await db.execute(
    `INSERT INTO referral_cases
     (id, case_number, client_id, provider_id, study_id, protocol_version_id, service_category, status, priority, intake_json, housing_status, housing_status_updated_at, sdoh_consent, contact_preference, agency_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'new', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    // New referrals land in the default agency until intake routing by agency exists; a supervisor assigns them.
    [id, caseNumber, clientId || null, providerId || null, studyId || null, protocolVersionId || null, serviceCategory, priority, JSON.stringify(intake), housingStatus, housingStatus ? createdAt : null, sdohConsent, contactPreference, DEFAULT_AGENCY_ID, createdAt, createdAt]
  );
  // The timeline event carries no copy of the intake's name, phone or free text.
  await db.execute(
    "INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, build_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [randomUUID(), id, clientId || null, eventType, JSON.stringify(intakeEventSummary(intake)), "Case created from a service request.", currentBuildId(), createdAt]
  );
  if (clientId) {
    await syncCaseMilestone({ caseId: id, actorUserId: clientId, actorRole: "client", milestoneType: "intake", assignedTeam: "intake_specialist", title: "Referral received", summary: "Initial referral intake is ready for review.", status: "open", source: { eventType } });
  }
  return { id, caseNumber, createdAt };
}

/** Appends an outcome to the ledger and updates the referral's current outcome. */
/**
 * `actorUserId` is null when no signed-in account took the step (a partner's single-use acknowledgement
 * link). The ledger and the case timeline then record no user; the milestone, whose author column is
 * required, is attributed to `milestoneUserId` (the handoff's sender) with the actor's role, or skipped.
 */
async function recordAccessOutcome({ caseId, value, source, actorUserId, actorRole, housingStatus, milestoneUserId = null }: { caseId: string; value: AccessOutcomeInput; source: OutcomeSource; actorUserId: string | null; actorRole: string; housingStatus: string | null; milestoneUserId?: string | null }) {
  const createdAt = now();
  const outcomeId = randomUUID();
  await withMySqlTransaction(db, async (connection) => {
    await connection.execute(
      "INSERT INTO referral_access_outcomes (id, case_id, outcome, barriers_json, housing_status_snapshot, connected_at, source, recorded_by, recorded_by_role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [outcomeId, caseId, value.outcome, JSON.stringify(value.barriers), housingStatus, value.connectedAt, source, actorUserId, actorRole, createdAt]
    );
    await connection.execute("UPDATE referral_cases SET access_outcome = ?, connected_at = ?, updated_at = ? WHERE id = ?", [value.outcome, value.connectedAt, createdAt, caseId]);
    // The case timeline is visible to the client, so the note stays neutral and
    // the barrier codes live in event data rather than free text.
    await connection.execute(
      "INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, build_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [randomUUID(), caseId, actorUserId, source === "client" ? "ACCESS_OUTCOME_SELF_REPORTED" : "ACCESS_OUTCOME_RECORDED", JSON.stringify({ outcome: value.outcome, barriers: value.barriers, source }), "Referral follow-up recorded.", currentBuildId(), createdAt]
    );
  });
  const milestoneActor = actorUserId ?? milestoneUserId;
  if (milestoneActor) await syncCaseMilestone({ caseId, actorUserId: milestoneActor, actorRole, milestoneType: "follow_up", assignedTeam: "care_coordinator", title: value.outcome === "connected" ? "Connected to service" : value.outcome === "lost_contact" ? "Lost contact — outreach needed" : "Not connected — barrier to resolve", summary: "Access outcome recorded from referral follow-up.", status: value.outcome === "connected" ? "completed" : "blocked", source: { source: "access_outcome", outcome: value.outcome } });
  return { id: outcomeId, createdAt };
}

/**
 * Routes that answer from bundled data and never touch the database.
 * A function declaration (hoisted, no start-up state) rather than a module-level Set: when module
 * start-up aborted half-way in the serverless bundle, the Set was never assigned and every request
 * failed with "Cannot read properties of undefined (reading 'has')".
 */
function isDatabaseFreeRoute(path: string) {
  return path === "/api/health" || path === "/api/providers" || path === "/api/directory/listings" || path === "/api/coverage/zips" || path === "/api/emergency-resources" || path === "/api/county-resources";
}

/** Set as the last step of module start-up; stays false/undefined if start-up threw part-way. */
let serverModuleReady = false;
export function isServerModuleReady() {
  return serverModuleReady === true;
}

function safeDatabaseMode(): string {
  try {
    return getDualDatabase().mode;
  } catch (error) {
    console.error("ZipShift dual-database adapter failed to start", error instanceof Error ? error.message : error);
    return "error";
  }
}

/** Base URL for links an admin sends (invites, reset links). PUBLIC_APP_URL wins over the request host. */
function publicOrigin(req: Request) {
  const configured = (process.env.PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  if (/^https?:\/\/[^\s/]+/.test(configured)) return configured;
  return `${req.protocol}://${req.get("host") || "localhost"}`;
}

function apiPath(req: Request) {
  return (req.originalUrl || req.url).split("?")[0].replace(/\/+$/, "") || "/";
}

/** Writes the access_audit row for a finished request, when the request is an auditable access. */
async function writeAccessAudit(req: Request, res: Response) {
  const classification = classifyAuditedRequest(req.method, apiPath(req), res.statusCode);
  if (!classification) return;
  let session = await getSession(req).catch(() => null);
  if (!session && classification.action === "LOGIN_SUCCEEDED") {
    // The new session is only in the Set-Cookie header at this point.
    const header = res.getHeader("set-cookie");
    const cookies = (Array.isArray(header) ? header : header ? [String(header)] : []).join("; ");
    const sessionId = new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`).exec(cookies)?.[1];
    const row = sessionId ? await authRepository.getSession(decodeURIComponent(sessionId), now()).catch(() => null) : null;
    if (row) session = { id: row.id, expiresAt: Number(row.expires_at), user: { id: row.user_id, email: row.email, displayName: row.display_name, role: row.role as Role, specialistRole: (row.specialist_role as SpecialistRole | null) || null }, staff: null, mfaVerified: Boolean(row.mfa_verified_at) };
  }
  if (classification.staffOnly && (!session || session.user.role === "client")) return;
  const reason = classification.action === "BREAK_GLASS" && typeof req.body?.reason === "string" ? req.body.reason : null;
  await recordAccessAudit(db, {
    action: classification.action,
    actorUserId: session?.user.id ?? null,
    actorRole: session?.staff?.role ?? session?.user.role ?? null,
    accessTier: session ? accessTier(session.user) : null,
    targetType: classification.targetType,
    // Break-glass names its case in the body (POST /api/staff/break-glass { caseId, reason }).
    // A handler can name the record it reached (res.locals.auditTargetId), e.g. the handoff behind a
    // partner acknowledgement link, so the token in that link's path is never written to the audit.
    targetId: (typeof res.locals.auditTargetId === "string" ? res.locals.auditTargetId : null) ?? classification.targetId ?? (classification.action === "BREAK_GLASS" && typeof req.body?.caseId === "string" ? req.body.caseId.slice(0, 64) : null),
    reason,
    httpMethod: req.method.toUpperCase(),
    httpStatus: res.statusCode,
  }, now());
}

/**
 * Schema migrations plus reference-data seeding, run at most once per process
 * (per serverless cold start) and retried on the next request if it fails.
 */
async function prepareDatabase() {
  if (process.env.DB_AUTO_MIGRATE !== "0") {
    const connection = await getMySqlPool().getConnection();
    try {
      await runMigrations(connection, loadMigrationFiles());
    } finally {
      connection.release();
    }
  }
  await importDirectoryOnce();
  // Needs the 20261211 columns; a database migrated by hand without them keeps serving the bundled list.
  await syncDirectoryListings(db as unknown as ReportStore).catch((error) => console.warn("Directory listing sync skipped:", error instanceof Error ? error.message : error));
  await seedIntakePacketLibrary();
  await applyDemoSeed(db, { enabled: isDemoSeedEnabled(), newId: randomUUID });
}

/** Pings the database for /api/health without running migrations. */
async function databaseHealth(): Promise<"ok" | "unconfigured" | "error"> {
  if (!isDatabaseConfigured()) return "unconfigured";
  try {
    const ping = db.query("SELECT 1 AS ok");
    await Promise.race([ping, new Promise((_, reject) => setTimeout(() => reject(new Error("Database health check timed out.")), 4000).unref())]);
    return "ok";
  } catch {
    return "error";
  }
}

/** Express 4 does not forward rejected promises; route them to the error handler instead of hanging the request. */
function forwardAsyncErrors(app: express.Express) {
  for (const method of ["get", "post", "put", "patch", "delete", "all", "use"] as const) {
    const original = (app[method] as (...args: unknown[]) => unknown).bind(app);
    (app as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => {
      if (method === "get" && args.length === 1 && typeof args[0] === "string") return original(...args);
      return original(...args.map((arg) => typeof arg === "function" && (arg as (...a: unknown[]) => unknown).length < 4
        ? (req: Request, res: Response, next: NextFunction) => {
            try {
              const result = (arg as (req: Request, res: Response, next: NextFunction) => unknown)(req, res, next);
              if (result && typeof (result as Promise<unknown>).catch === "function") (result as Promise<unknown>).catch(next);
            } catch (error) {
              next(error);
            }
          }
        : arg));
    };
  }
}

export type ZipShiftAppOptions = {
  /** Serve the built SPA from dist/public with an index.html fallback (off on Vercel, where the CDN serves it). */
  serveStatic?: boolean;
};

/** Creates the Express app. Database work is deferred to the first request that needs it. */
export async function createZipShiftApp(options: ZipShiftAppOptions = {}) {
  const serveStatic = options.serveStatic ?? true;
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  forwardAsyncErrors(app);

  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true }));

  // Always 200 JSON: a start-up or configuration failure shows up as db:"error", never as a 500.
  app.get("/api/health", async (_req, res) => {
    let dbStatus: "ok" | "unconfigured" | "error" = "error";
    try {
      dbStatus = await databaseHealth();
    } catch {
      dbStatus = "error";
    }
    const databaseMode = safeDatabaseMode();
    let schema = "unknown";
    try {
      schema = databaseReadiness().state;
    } catch {
      schema = "unknown";
    }
    res.set("Cache-Control", "no-store").status(200).json({
      ok: true,
      db: databaseMode === "error" ? "error" : dbStatus,
      schema,
      researchExports: isResearchSecretConfigured() ? "enabled" : "disabled",
      demoSeed: isDemoSeedEnabled(),
      databaseMode,
    });
  });

  // Fail closed: research and export endpoints need a stable pseudonym secret of 32+ bytes.
  app.use("/api", (req, res, next) => {
    if (isResearchOrExportRoute(apiPath(req)) && !isResearchSecretConfigured()) {
      res.status(503).json({ error: RESEARCH_SECRET_UNAVAILABLE_MESSAGE, code: "research_secret_missing" });
      return;
    }
    next();
  });

  // Database gate: 503 JSON when unconfigured; otherwise migrate/seed once per cold start.
  app.use("/api", async (req, res, next) => {
    if (isDatabaseFreeRoute(apiPath(req))) return next();
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: "The database is not configured for this deployment.", code: "db_unconfigured" });
      return;
    }
    try {
      await ensureDatabaseReady(prepareDatabase);
      next();
    } catch (error) {
      console.error("ZipShift database is not ready", error instanceof Error ? error.message : error);
      const code = error instanceof DatabaseUnavailableError ? error.code : "db_unavailable";
      res.status(503).json({ error: "The database is temporarily unavailable. Please try again shortly.", code });
    }
  });

  // Append-only access audit (spec §6): identified case views, exports and approvals, break-glass,
  // account/role/MFA/invite changes, and sign-ins. The row is written before the response ends,
  // so it is not lost when a serverless function is frozen after replying.
  app.use("/api", (req, res, next) => {
    const originalEnd = res.end.bind(res) as (...args: unknown[]) => Response;
    let ending = false;
    (res as unknown as { end: (...args: unknown[]) => Response }).end = (...args: unknown[]) => {
      if (ending) return res;
      ending = true;
      writeAccessAudit(req, res)
        .catch((error) => console.error("ZipShift access audit write failed", error instanceof Error ? error.message : error))
        .finally(() => originalEnd(...args));
      return res;
    };
    next();
  });

  // Least privilege for research-only accounts, enforced before any handler:
  // only the allowlisted de-identified, aggregate, and pseudonymous routes
  // are reachable. Everything else under /api answers 403.
  app.use("/api", (req, res, next) => {
    getSession(req)
      .then((session) => {
        if (session && accessTier(session.user) === "researcher" && !isResearcherAllowedRoute(req.method, req.originalUrl)) {
          res.status(403).json({ error: RESEARCHER_FORBIDDEN_MESSAGE });
          return;
        }
        next();
      })
      .catch(next);
  });

  // requireCapability: one route policy table (server/routePolicy.ts) checked against the
  // shared permission matrix before any handler runs. Staff must also have passed MFA.
  app.use("/api", (req, res, next) => {
    const entry = findRoutePolicy(req.method, apiPath(req));
    if (!entry || entry.policy.access === "public") return next();
    getSession(req)
      .then((session) => {
        if (!session) {
          res.status(401).json({ error: "Sign in is required." });
          return;
        }
        if (session.staff && !session.mfaVerified && !MFA_EXEMPT_ROUTES.has(`${entry.method} ${entry.path}`)) {
          res.status(403).json({ error: "Set up two-step sign-in to continue.", code: "mfa_required" });
          return;
        }
        if (entry.policy.access === "client" && session.user.role !== "client") {
          res.status(403).json({ error: "You do not have permission to access this workspace." });
          return;
        }
        if (entry.policy.access === "capability" && !entry.policy.anyOf.some((capability) => can(session.staff?.role, capability))) {
          res.status(403).json({ error: "Your role does not include this action.", code: "capability_required" });
          return;
        }
        next();
      })
      .catch(next);
  });

  app.get("/api/admin/database-parity", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    res.json({ parity: getDualDatabase().snapshot() });
  });
  app.get("/api/admin/database-health", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    const health = await getDualDatabase().health();
    res.json({ mode: getDualDatabase().mode, health });
  });

  app.get("/api/setup/status", async (_req, res) => {
    // With SUPER_ADMIN_EMAILS set, the owner signs in normally and is granted admin at sign-in,
    // so the Admin portal shows its sign-in form instead of the token-gated first-admin form.
    res.json({ needsAdminSetup: !(await hasAdmin()) && !superAdminAllowlistConfigured(), setupTokenConfigured: bootstrapTokenConfigured() });
  });

  // First-admin bootstrap. Needs ADMIN_BOOTSTRAP_TOKEN (set by the owner in the deployment's
  // environment, never in code or logs) and works only while no administrator exists. The
  // administrator chooses their own password and must enroll MFA before any staff route opens.
  app.post("/api/setup/admin", async (req, res) => {
    const { email, password, displayName, setupToken } = req.body as { email?: string; password?: string; displayName?: string; setupToken?: string };
    if (await hasAdmin()) return res.status(409).json({ error: "An administrator has already been configured." });
    if (!bootstrapTokenConfigured()) return res.status(403).json({ error: "First-admin setup is locked. Set ADMIN_BOOTSTRAP_TOKEN (32+ characters) in the deployment environment.", code: "setup_token_required" });
    const presented = (req.headers["x-setup-token"] as string | undefined) || setupToken;
    if (!bootstrapTokenMatches(presented)) return res.status(403).json({ error: "The setup token is not valid.", code: "setup_token_invalid" });
    if (!displayName?.trim() || displayName.trim().length < 2 || displayName.trim().length > 100 || !validateEmail(email) || !validatePassword(password)) {
      return res.status(400).json({ error: "Provide a valid name, email, and a password of at least 12 characters containing letters and numbers." });
    }
    const safeEmail = (email as string).trim().toLowerCase();
    const safePassword = password as string;
    const timestamp = now();
    const user: AppUser = { id: randomUUID(), email: safeEmail, displayName: displayName.trim(), role: "admin" };
    try {
      await withMySqlTransaction(db, async (connection) => {
        await connection.execute(
          "INSERT INTO app_users (id, email, display_name, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, 'admin', ?, ?)",
          [user.id, user.email, user.displayName, hashPassword(safePassword), timestamp, timestamp]
        );
        await connection.execute("INSERT INTO staff_memberships (id, user_id, agency_id, role, team, is_active, created_by, created_at, updated_at) VALUES (?, ?, ?, 'org_admin', NULL, TRUE, ?, ?, ?)", [randomUUID(), user.id, DEFAULT_AGENCY_ID, user.id, timestamp, timestamp]);
      });
      await recordAdminAudit(user.id, "FIRST_ADMIN_BOOTSTRAPPED", "user", user.id, { agencyId: DEFAULT_AGENCY_ID });
      await startSession(res, user.id, { staff: true, mfaVerified: false });
      res.status(201).json({ user, mfaEnrollmentRequired: true });
    } catch (error: any) {
      res.status(error?.code === "ER_DUP_ENTRY" ? 409 : 500).json({ error: error?.code === "ER_DUP_ENTRY" ? "An account with that email already exists." : "Unable to create the administrator account." });
    }
  });

  app.post("/api/auth/register", async (req, res) => {
    const { email, password, displayName, dateOfBirth } = req.body as { email?: string; password?: string; displayName?: string; dateOfBirth?: string };
    if (!displayName?.trim() || displayName.trim().length < 2 || displayName.trim().length > 100 || !validateEmail(email) || !validatePassword(password)) {
      return res.status(400).json({ error: "Provide a valid name, email, and a password of at least 12 characters containing letters and numbers." });
    }
    const ageCheck = validateLogicalAge(dateOfBirth);
    if (!ageCheck.valid) {
      return res.status(400).json({ error: ageCheck.error });
    }
    const safeEmail = (email as string).trim().toLowerCase();
    const safePassword = password as string;
    const safeDateOfBirth = dateOfBirth as string;
    const timestamp = now();
    const user: AppUser = { id: randomUUID(), email: safeEmail, displayName: displayName.trim(), role: "client" };
    try {
      await db.execute(
        "INSERT INTO app_users (id, email, display_name, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, 'client', ?, ?)",
        [user.id, user.email, user.displayName, hashPassword(safePassword), timestamp, timestamp]
      );
      await db.execute("INSERT INTO client_profiles (user_id, date_of_birth, updated_at) VALUES (?, ?, ?)", [user.id, safeDateOfBirth, timestamp]);
      await startSession(res, user.id);
      res.status(201).json({ user });
    } catch (error: any) {
      res.status(error?.code === "ER_DUP_ENTRY" ? 409 : 500).json({ error: error?.code === "ER_DUP_ENTRY" ? "An account with that email already exists." : "Unable to create the account." });
    }
  });

  app.post("/api/auth/login", async (req, res) => {
    const { email, username, password } = req.body as { email?: string; username?: string; password?: string };
    const identifier = (email || username || "").trim().toLowerCase();
    if (!identifier || !password) return res.status(400).json({ error: "Email and password are required." });

    const row = await authRepository.getActiveUserByEmail(identifier);
    if (row && Number(row.locked_until || 0) > now()) return res.status(423).json({ error: LOCKED_MESSAGE, code: "locked" });
    if (!row || !verifyPassword(password, row.password_hash)) {
      if (row) await recordFailedSignIn(row.id);
      return res.status(401).json({ error: "Invalid email or password." });
    }
    await clearFailedSignIns(row.id);
    const user = userFromRow(row as unknown as RowDataPacket);
    // Owner accounts named in SUPER_ADMIN_EMAILS become full-access administrators here (idempotent).
    const superAdmin = await ensureSuperAdmin(db, user, { agencyId: DEFAULT_AGENCY_ID, now: now(), newId: randomUUID });
    if (superAdmin.granted) {
      if (superAdmin.changed) await recordAdminAudit(user.id, "SUPER_ADMIN_GRANTED", "user", user.id, { agencyId: DEFAULT_AGENCY_ID, role: "org_admin", source: "SUPER_ADMIN_EMAILS" });
      user.role = "admin";
      user.specialistRole = null;
    }
    if (user.role === "client") {
      await startSession(res, user.id);
      return res.json({ user });
    }
    // Staff: a correct password alone never opens staff routes.
    const [factorRows] = await db.query<RowDataPacket[]>("SELECT enabled_at FROM staff_mfa_factors WHERE user_id = ? LIMIT 1", [user.id]);
    if (factorRows[0]?.enabled_at) {
      const challenge = newOpaqueToken();
      const timestamp = now();
      await db.execute("INSERT INTO mfa_challenges (id, user_id, token_hash, attempts, expires_at, used_at, created_at) VALUES (?, ?, ?, 0, ?, NULL, ?)", [randomUUID(), user.id, hashToken(challenge), timestamp + MFA_CHALLENGE_TTL_MS, timestamp]);
      return res.json({ mfaRequired: true, challenge });
    }
    // Staff who have not enrolled yet (accounts from before MFA) get a session that can only enroll.
    await startSession(res, user.id, { staff: true, mfaVerified: false });
    res.json({ user, mfaEnrollmentRequired: true });
  });

  // Second step: TOTP code (or a single-use recovery code) for the challenge from /api/auth/login.
  app.post("/api/auth/mfa/verify", async (req, res) => {
    const body = req.body as { challenge?: unknown; code?: unknown; recoveryCode?: unknown };
    if (typeof body.challenge !== "string" || (typeof body.code !== "string" && typeof body.recoveryCode !== "string")) return res.status(400).json({ error: "Enter the 6-digit code from your authenticator app or a recovery code." });
    if (!isMfaConfigured()) return res.status(503).json({ error: MFA_KEY_UNAVAILABLE_MESSAGE, code: "mfa_key_missing" });
    const timestamp = now();
    const [challengeRows] = await db.query<RowDataPacket[]>("SELECT c.id, c.user_id, c.attempts, u.locked_until FROM mfa_challenges c JOIN app_users u ON u.id = c.user_id WHERE c.token_hash = ? AND c.used_at IS NULL AND c.expires_at > ? AND u.is_active = TRUE LIMIT 1", [hashToken(body.challenge), timestamp]);
    const challenge = challengeRows[0];
    if (!challenge) return res.status(401).json({ error: "This sign-in attempt expired. Sign in again.", code: "challenge_expired" });
    if (Number(challenge.locked_until || 0) > timestamp) return res.status(423).json({ error: LOCKED_MESSAGE, code: "locked" });
    if (Number(challenge.attempts) >= LOGIN_LOCKOUT_THRESHOLD) return res.status(401).json({ error: "Too many incorrect codes. Sign in again.", code: "challenge_expired" });
    const userId = String(challenge.user_id);
    let verified = false;
    if (typeof body.code === "string") {
      const [factorRows] = await db.query<RowDataPacket[]>("SELECT secret_ciphertext, last_used_step FROM staff_mfa_factors WHERE user_id = ? AND enabled_at IS NOT NULL LIMIT 1", [userId]);
      if (factorRows[0]) {
        const step = verifyTotp(decryptSecret(String(factorRows[0].secret_ciphertext)), body.code, timestamp, factorRows[0].last_used_step === null || factorRows[0].last_used_step === undefined ? null : Number(factorRows[0].last_used_step));
        if (step !== null) {
          const [updated] = await db.execute("UPDATE staff_mfa_factors SET last_used_step = ?, updated_at = ? WHERE user_id = ? AND (last_used_step IS NULL OR last_used_step < ?)", [step, timestamp, userId, step]);
          verified = Boolean((updated as any).affectedRows);
        }
      }
    } else {
      const [updated] = await db.execute("UPDATE staff_mfa_recovery_codes SET used_at = ? WHERE user_id = ? AND code_hash = ? AND used_at IS NULL", [timestamp, userId, hashRecoveryCode(String(body.recoveryCode))]);
      verified = Boolean((updated as any).affectedRows);
      if (verified) await recordAdminAudit(userId, "MFA_RECOVERY_CODE_USED", "user", userId);
    }
    if (!verified) {
      await db.execute("UPDATE mfa_challenges SET attempts = attempts + 1 WHERE id = ?", [challenge.id]);
      await recordFailedSignIn(userId);
      return res.status(401).json({ error: "That code did not work. Try the current code from your authenticator app." });
    }
    const [consumed] = await db.execute("UPDATE mfa_challenges SET used_at = ? WHERE id = ? AND used_at IS NULL", [timestamp, challenge.id]);
    if (!(consumed as any).affectedRows) return res.status(401).json({ error: "This sign-in attempt expired. Sign in again.", code: "challenge_expired" });
    await clearFailedSignIns(userId);
    const [userRows] = await db.query<RowDataPacket[]>("SELECT id, email, display_name, role, specialist_role FROM app_users WHERE id = ? AND is_active = TRUE LIMIT 1", [userId]);
    if (!userRows[0]) return res.status(401).json({ error: "This account is not active." });
    await startSession(res, userId, { staff: true, mfaVerified: true });
    res.json({ user: userFromRow(userRows[0]) });
  });

  // Enrollment (TOTP + 10 recovery codes) for the signed-in staff member. Re-enrollment needs an admin MFA reset.
  app.post("/api/auth/mfa/enroll", async (req, res) => {
    const session = await requireSession(req, res);
    if (!session) return;
    if (!session.staff) return res.status(400).json({ error: "Two-step sign-in is for staff accounts." });
    if (!isMfaConfigured()) return res.status(503).json({ error: MFA_KEY_UNAVAILABLE_MESSAGE, code: "mfa_key_missing" });
    const [factorRows] = await db.query<RowDataPacket[]>("SELECT enabled_at FROM staff_mfa_factors WHERE user_id = ? LIMIT 1", [session.user.id]);
    if (factorRows[0]?.enabled_at) return res.status(409).json({ error: "Two-step sign-in is already set up. Ask an administrator to reset it if you lost your device." });
    const secret = generateTotpSecret();
    const timestamp = now();
    await db.execute(
      `INSERT INTO staff_mfa_factors (user_id, factor_type, secret_ciphertext, enabled_at, last_used_step, created_at, updated_at) VALUES (?, 'totp', ?, NULL, NULL, ?, ?)
       ON DUPLICATE KEY UPDATE secret_ciphertext = VALUES(secret_ciphertext), enabled_at = NULL, last_used_step = NULL, updated_at = VALUES(updated_at)`,
      [session.user.id, encryptSecret(secret), timestamp, timestamp]
    );
    res.json({ secret, otpauthUri: otpauthUri(secret, session.user.email) });
  });

  app.post("/api/auth/mfa/activate", async (req, res) => {
    const session = await requireSession(req, res);
    if (!session) return;
    if (!session.staff) return res.status(400).json({ error: "Two-step sign-in is for staff accounts." });
    if (!isMfaConfigured()) return res.status(503).json({ error: MFA_KEY_UNAVAILABLE_MESSAGE, code: "mfa_key_missing" });
    const [factorRows] = await db.query<RowDataPacket[]>("SELECT secret_ciphertext, enabled_at FROM staff_mfa_factors WHERE user_id = ? LIMIT 1", [session.user.id]);
    if (!factorRows[0] || factorRows[0].enabled_at) return res.status(409).json({ error: "Start two-step sign-in setup first." });
    const timestamp = now();
    const step = verifyTotp(decryptSecret(String(factorRows[0].secret_ciphertext)), (req.body as { code?: unknown })?.code, timestamp);
    if (step === null) return res.status(400).json({ error: "That code did not match. Enter the current 6-digit code from your authenticator app." });
    const recoveryCodes = generateRecoveryCodes();
    await withMySqlTransaction(db, async (connection) => {
      await connection.execute("UPDATE staff_mfa_factors SET enabled_at = ?, last_used_step = ?, updated_at = ? WHERE user_id = ?", [timestamp, step, timestamp, session.user.id]);
      await connection.execute("DELETE FROM staff_mfa_recovery_codes WHERE user_id = ?", [session.user.id]);
      for (const code of recoveryCodes) await connection.execute("INSERT INTO staff_mfa_recovery_codes (id, user_id, code_hash, used_at, created_at) VALUES (?, ?, ?, NULL, ?)", [randomUUID(), session.user.id, hashRecoveryCode(code), timestamp]);
      await connection.execute("UPDATE app_sessions SET mfa_verified_at = ? WHERE id = ?", [timestamp, session.id]);
    });
    await recordAdminAudit(session.user.id, "MFA_ENROLLED", "user", session.user.id, { factor: "totp", recoveryCodes: recoveryCodes.length });
    res.json({ success: true, recoveryCodes });
  });

  // Invite preview: who the invite is for and where, never the token itself.
  app.get("/api/invites/:token", async (req, res) => {
    const [rows] = await db.query<RowDataPacket[]>("SELECT i.email, i.display_name, i.role, i.team, i.expires_at, i.accepted_at, i.revoked_at, a.name AS agency_name FROM invites i JOIN agencies a ON a.id = i.agency_id WHERE i.token_hash = ? LIMIT 1", [hashToken(req.params.token)]);
    const invite = rows[0];
    if (!invite) return res.status(404).json({ error: "This invite link is not valid." });
    if (invite.accepted_at || invite.revoked_at || Number(invite.expires_at) <= now()) return res.status(410).json({ error: "This invite has already been used or has expired. Ask your administrator for a new one.", code: "invite_unavailable" });
    res.json({ invite: { email: invite.email, displayName: invite.display_name || "", role: invite.role, roleLabel: isStaffRole(invite.role) ? STAFF_ROLE_LABELS[invite.role] : invite.role, team: invite.team || null, agencyName: invite.agency_name, expiresAt: Number(invite.expires_at) } });
  });

  // Accepting an invite creates the account with the preset role and agency (single use, 72 h),
  // then the new staff member must enroll MFA before any staff route opens.
  app.post("/api/invites/accept", async (req, res) => {
    const { token, displayName, password } = req.body as { token?: unknown; displayName?: unknown; password?: unknown };
    if (typeof token !== "string" || !token) return res.status(400).json({ error: "This invite link is not valid." });
    if (typeof displayName !== "string" || displayName.trim().length < 2 || displayName.trim().length > 100 || !validatePassword(password)) return res.status(400).json({ error: "Provide your name and a password of at least 12 characters containing letters and numbers." });
    const timestamp = now();
    const [rows] = await db.query<RowDataPacket[]>("SELECT id, email, role, agency_id, team, expires_at, accepted_at, revoked_at FROM invites WHERE token_hash = ? LIMIT 1", [hashToken(token)]);
    const invite = rows[0];
    if (!invite) return res.status(404).json({ error: "This invite link is not valid." });
    if (invite.accepted_at || invite.revoked_at || Number(invite.expires_at) <= timestamp || !isStaffRole(invite.role)) return res.status(410).json({ error: "This invite has already been used or has expired. Ask your administrator for a new one.", code: "invite_unavailable" });
    const [existing] = await db.query<RowDataPacket[]>("SELECT id FROM app_users WHERE email = ? LIMIT 1", [invite.email]);
    if (existing[0]) return res.status(409).json({ error: "An account already exists for this email. Ask your administrator to add your agency membership instead." });
    const role = invite.role as StaffRole;
    const team = (invite.team as StaffTeam | null) || null;
    const account = legacyAccountFor(role, team);
    const userId = randomUUID();
    try {
      await withMySqlTransaction(db, async (connection) => {
        // Claim the invite first: a second acceptance (or a race) finds nothing to claim.
        const [claimed] = await connection.execute("UPDATE invites SET accepted_at = ?, accepted_user_id = ? WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?", [timestamp, userId, invite.id, timestamp]);
        if (!(claimed as any).affectedRows) throw Object.assign(new Error("invite_unavailable"), { code: "INVITE_UNAVAILABLE" });
        await connection.execute("INSERT INTO app_users (id, email, display_name, password_hash, role, specialist_role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [userId, invite.email, displayName.trim(), hashPassword(password as string), account.role, account.specialistRole, timestamp, timestamp]);
        await connection.execute("INSERT INTO staff_memberships (id, user_id, agency_id, role, team, is_active, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, TRUE, NULL, ?, ?)", [randomUUID(), userId, invite.agency_id, role, team, timestamp, timestamp]);
      });
    } catch (error: any) {
      if (error?.code === "INVITE_UNAVAILABLE") return res.status(410).json({ error: "This invite has already been used or has expired. Ask your administrator for a new one.", code: "invite_unavailable" });
      if (error?.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "An account already exists for this email. Ask your administrator to add your agency membership instead." });
      throw error;
    }
    await recordAdminAudit(userId, "INVITE_ACCEPTED", "invite", String(invite.id), { role, agencyId: invite.agency_id });
    await startSession(res, userId, { staff: true, mfaVerified: false });
    res.status(201).json({ user: { id: userId, email: invite.email, displayName: displayName.trim(), role: account.role, specialistRole: account.specialistRole }, mfaEnrollmentRequired: true });
  });

  app.post("/api/auth/forgot-password", async (req, res) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const generic = "If an active account exists for that email, password-reset instructions are ready.";
    if (!validateEmail(email)) return res.json({ message: generic });
    const [rows] = await db.query<RowDataPacket[]>("SELECT id FROM app_users WHERE email = ? AND is_active = TRUE LIMIT 1", [email]);
    if (!rows[0]) return res.json({ message: generic });
    const rawToken = randomBytes(32).toString("hex");
    const timestamp = now();
    await db.execute("DELETE FROM password_reset_tokens WHERE user_id = ? OR expires_at < ?", [rows[0].id, timestamp]);
    await db.execute("INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)", [randomUUID(), rows[0].id, createHash("sha256").update(rawToken).digest("hex"), timestamp + 30 * 60 * 1000, timestamp]);
    // Never echo the reset token from a deployed environment (Vercel sets VERCEL even on preview builds).
    res.json({ message: generic, ...(process.env.NODE_ENV !== "production" && !process.env.VERCEL ? { resetToken: rawToken } : {}) });
  });

  app.post("/api/auth/reset-password", async (req, res) => {
    const { token, password } = req.body as { token?: string; password?: string };
    if (!token || !validatePassword(password)) return res.status(400).json({ error: "Use a valid reset link and a password of at least 12 characters containing letters and numbers." });
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const [rows] = await db.query<RowDataPacket[]>("SELECT id, user_id FROM password_reset_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? LIMIT 1", [tokenHash, now()]);
    if (!rows[0]) return res.status(400).json({ error: "This reset link is invalid or has expired." });
    const timestamp = now();
    await db.execute("UPDATE app_users SET password_hash = ?, updated_at = ? WHERE id = ? AND is_active = TRUE", [hashPassword(password as string), timestamp, rows[0].user_id]);
    await db.execute("UPDATE password_reset_tokens SET used_at = ? WHERE id = ?", [timestamp, rows[0].id]);
    await db.execute("DELETE FROM app_sessions WHERE user_id = ?", [rows[0].user_id]);
    res.json({ success: true, message: "Password updated. Please sign in again." });
  });

  app.post("/api/auth/logout", async (req, res) => {
    const session = await getSession(req);
    if (session) await db.execute("DELETE FROM app_sessions WHERE id = ?", [session.id]);
    res.clearCookie(SESSION_COOKIE, { path: "/", httpOnly: true, sameSite: "lax", secure: useSecureCookies() });
    res.json({ success: true });
  });

  app.get("/api/auth/me", async (req, res) => {
    const session = await getSession(req);
    if (!session) return res.status(401).json({ error: "Not signed in." });
    const staff = session.staff ? { role: session.staff.role, roleLabel: STAFF_ROLE_LABELS[session.staff.role], agencyId: session.staff.agencyId, team: session.staff.team, capabilities: staffCapabilities(session.staff) } : null;
    res.json({ user: session.user, expiresAt: session.expiresAt, staff, mfa: session.staff ? { required: true, verified: session.mfaVerified } : null });
  });

  app.get("/api/auth/verify", async (req, res) => {
    const session = await getSession(req);
    if (!session) return res.status(401).json({ error: "Not signed in." });
    res.json({ user: session.user });
  });

  app.get("/api/profile", async (req, res) => {
    const session = await requireSession(req, res);
    if (!session) return;
    const row = await clientProfileRepository.getByUserId(session.user.id);
    res.json({ user: session.user, profile: row ? { phone: row.phone, city: row.city, language: row.language, accessibility: parseJson(row.accessibility_json, []) } : null });
  });

  app.put("/api/profile", async (req, res) => {
    const session = await requireSession(req, res);
    if (!session) return;
    if (session.user.role !== "client") return res.status(403).json({ error: "Only client profiles can be updated here." });
    const profile = normalizeClientProfile(req.body as Record<string, unknown>, session.user.displayName);
    const timestamp = now();
    await db.execute("UPDATE app_users SET display_name = ?, updated_at = ? WHERE id = ?", [profile.displayName, timestamp, session.user.id]);
    await db.execute(
      `INSERT INTO client_profiles (user_id, phone, city, language, accessibility_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE phone = VALUES(phone), city = VALUES(city), language = VALUES(language), accessibility_json = VALUES(accessibility_json), updated_at = VALUES(updated_at)`,
      [
        session.user.id,
        profile.phone,
        profile.city,
        profile.language,
        JSON.stringify(profile.accessibility),
        timestamp,
      ]
    );
    res.json({ success: true });
  });

  app.get("/api/saved-resources", async (req, res) => {
    const session = await requireSession(req, res);
    if (!session) return;
    const [rows] = await db.query<RowDataPacket[]>("SELECT provider_id, created_at FROM saved_resources WHERE user_id = ? ORDER BY created_at DESC", [session.user.id]);
    res.json({ saved: rows.map((row) => ({ providerId: row.provider_id, createdAt: Number(row.created_at) })) });
  });

  app.put("/api/saved-resources/:providerId", async (req, res) => {
    const session = await requireSession(req, res);
    if (!session) return;
    await db.execute("INSERT IGNORE INTO saved_resources (user_id, provider_id, created_at) VALUES (?, ?, ?)", [session.user.id, req.params.providerId, now()]);
    res.json({ success: true });
  });

  app.delete("/api/saved-resources/:providerId", async (req, res) => {
    const session = await requireSession(req, res);
    if (!session) return;
    await db.execute("DELETE FROM saved_resources WHERE user_id = ? AND provider_id = ?", [session.user.id, req.params.providerId]);
    res.json({ success: true });
  });

  app.get("/api/directory", async (req, res) => {
    const search = String(req.query.search || "").trim();
    const city = String(req.query.city || "").trim();
    const category = String(req.query.category || "").trim();
    const rows = await directoryRepository.search({ search, city, category });
    const viewer = await getSession(req);
    const showSensitive = Boolean(viewer && canAccessIdentifiedData(viewer.user));
    // Sensitive-location services are hidden unless care-team staff are signed in (Privacy 5), and the retired
    // No provider score is stored or sent; the retired score was removed (brief (e)2).
    res.json({ resources: rows.filter((row) => showSensitive || (!row.is_sensitive && !isSensitiveLocation(row as unknown as Record<string, unknown>))).map((row) => ({
      id: row.id, sourceId: row.source_id, name: row.name, category: row.category, city: row.city, zip: row.zip,
      canonicalProviderId: row.canonical_provider_id || null,
      address: row.address, phone: row.phone, verified: Boolean(row.verified),
      transitBurden: row.transit_burden, requiredDocs: parseJson(row.required_docs_json, []), latitude: Number(row.latitude),
      longitude: Number(row.longitude), intakeNotes: row.intake_notes, accessOutcome: row.access_outcome, serviceNotes: row.service_notes,
    })) });
  });

  app.get("/api/resources/canonical", async (_req, res) => {
    const [rows] = await db.query<RowDataPacket[]>("SELECT * FROM directory_resources ORDER BY city, name");
    const [scheduleRows] = await db.query<RowDataPacket[]>("SELECT provider_id, schedule_summary, verification_state, source_document FROM provider_operating_requirements");
    const scheduleByProvider = new Map(scheduleRows.map((row) => [row.provider_id, { summary: row.schedule_summary, state: row.verification_state, source: row.source_document }]));
    const linkedDirectory = new Map<string, RowDataPacket[]>();
    const directoryOnly: RowDataPacket[] = [];
    for (const row of rows) {
      if (row.canonical_provider_id) {
        const current = linkedDirectory.get(row.canonical_provider_id) || [];
        current.push(row);
        linkedDirectory.set(row.canonical_provider_id, current);
      } else if (!isSensitiveLocation(row as unknown as Record<string, unknown>)) {
        directoryOnly.push(row);
      }
    }

    const navigatorResources = (withoutSensitiveLocations(providersData as Array<Record<string, unknown>>) as unknown as NavigatorProvider[]).map((provider) => ({
      id: provider.record_id,
      source: "navigator",
      name: provider.org_name,
      programName: provider.program_name || null,
      category: provider.service_category,
      city: provider.city,
      address: provider.address,
      phone: provider.phone,
      hours: provider.hours || null,
      verified: provider.verification_status === "Verified",
      directoryReferences: (linkedDirectory.get(provider.record_id) || []).map((row) => row.source_id),
      operatingSchedule: scheduleByProvider.get(provider.record_id)?.summary || null,
      scheduleSource: scheduleByProvider.get(provider.record_id)?.source || null,
    }));
    const distinctDirectory = directoryOnly.map((row) => ({
      id: row.id,
      source: "attached-directory",
      name: row.name,
      programName: null,
      category: row.category,
      city: row.city,
      address: row.address,
      phone: row.phone,
      hours: null,
      verified: Boolean(row.verified),
      directoryReferences: [row.source_id],
    }));
    res.json({
      resources: [...navigatorResources, ...distinctDirectory],
      sourceCounts: { navigator: navigatorResources.length, directoryOnly: distinctDirectory.length, linkedDirectoryRecords: rows.length - distinctDirectory.length },
    });
  });

  app.get("/api/operations/schedules", async (_req, res) => {
    const [rows] = await db.query<RowDataPacket[]>("SELECT provider_id, provider_name, schedule_summary, verification_state, source_document FROM provider_operating_requirements ORDER BY provider_name");
    res.json({ schedules: rows.map((row) => ({ providerId: row.provider_id, providerName: row.provider_name, scheduleSummary: row.schedule_summary, verificationState: row.verification_state, sourceDocument: row.source_document })) });
  });

  // Public finder data: domestic-violence and other sensitive-location listings are never sent (Privacy 5).
  const publicProviders = withoutSensitiveLocations(providersData as Array<Record<string, unknown>>);
  app.get("/api/providers", (_req, res) => res.json(publicProviders));

  app.get("/api/coverage/zips", (_req, res) => {
    res.json({ zipCodes: COVERED_ZIPS, privacy: "Zip selections are aggregated by day. ZipShift does not retain IP addresses or user identifiers with search demand." });
  });

  app.post("/api/analytics/zip-search", async (req, res) => {
    const zipCode = typeof req.body?.zipCode === "string" ? req.body.zipCode.trim() : "";
    if (!isCoveredZip(zipCode)) return res.status(400).json({ error: "Select a covered five-digit ZIP code." });
    const searchDate = new Date().toISOString().slice(0, 10);
    await db.execute(
      `INSERT INTO zip_search_aggregates (search_date, zip_code, search_count, updated_at)
       VALUES (?, ?, 1, ?)
       ON DUPLICATE KEY UPDATE search_count = search_count + 1, updated_at = VALUES(updated_at)`,
      [searchDate, zipCode, now()]
    );
    res.status(204).end();
  });

  app.post("/api/analytics/field-event", async (req, res) => {
    const eventType = typeof req.body?.eventType === "string" ? req.body.eventType : "";
    const resourceId = typeof req.body?.resourceId === "string" ? req.body.resourceId.trim().slice(0, 180) || null : null;
    const sessionKey = typeof req.body?.sessionKey === "string" && /^[a-zA-Z0-9_-]{12,80}$/.test(req.body.sessionKey) ? req.body.sessionKey : null;
    const metadata = req.body?.metadata && typeof req.body.metadata === "object" && !Array.isArray(req.body.metadata) ? req.body.metadata : {};
    if (!FIELD_TEST_EVENT_TYPES.includes(eventType as typeof FIELD_TEST_EVENT_TYPES[number])) return res.status(400).json({ error: "Unsupported field-test event." });
    await db.execute("INSERT INTO field_test_events (id, event_type, resource_id, session_key, metadata_json, build_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [randomUUID(), eventType, resourceId, sessionKey, JSON.stringify(metadata), currentBuildId(), now()]);
    res.status(204).end();
  });

  app.get("/api/staff/reports/field-test", async (req, res) => {
    const session = await requireRole(req, res, ["admin", "researcher"]);
    if (!session) return;
    const periodDays = 30;
    const nowMs = now();
    const periodStart = nowMs - periodDays * 24 * 60 * 60 * 1000;
    const [rows, historyRows] = await Promise.all([
      db.query<RowDataPacket[]>("SELECT event_type, COUNT(*) AS event_count, COUNT(DISTINCT NULLIF(session_key, '')) AS participant_count FROM field_test_events WHERE created_at >= ? GROUP BY event_type ORDER BY event_count DESC", [periodStart]),
      db.query<RowDataPacket[]>("SELECT event_type, created_at FROM field_test_events WHERE created_at >= ? ORDER BY created_at ASC", [periodStart]),
    ]);
    // Small cells (1–10) are suppressed by the shared helper (spec §6).
    res.json(buildFieldTestReport({
      periodDays,
      periodStart,
      nowMs,
      eventCounts: rows[0].map((row) => ({ eventType: String(row.event_type), count: Number(row.event_count), participants: Number(row.participant_count) })),
      eventTimes: historyRows[0].map((row) => ({ eventType: String(row.event_type), createdAt: Number(row.created_at) })),
    }));
  });

  app.get("/api/staff/reports/zip-demand", async (req, res) => {
    const session = await requireRole(req, res, ["admin", "researcher"]);
    if (!session) return;
    const [rows] = await db.query<RowDataPacket[]>(
      "SELECT zip_code, SUM(search_count) AS count FROM zip_search_aggregates WHERE search_date >= DATE_SUB(CURDATE(), INTERVAL 90 DAY) GROUP BY zip_code ORDER BY count DESC"
    );
    // Counts of 1–10 are suppressed by the shared small-cell helper (spec §6).
    res.json({
      periodDays: 90,
      ...buildZipDemandReport(rows.map((row) => ({ zipCode: String(row.zip_code), count: Number(row.count) }))),
      methodology: "Aggregate covered-ZIP selections only; no IP address, session ID, account ID, or search terms are stored with this metric. Counts from 1 to 10 are suppressed.",
    });
  });

  app.post("/api/intake", async (req, res) => {
    const { name, phone, situation, needs, consent, providerId, priority, handoff, studyId, protocolVersionId, researchConsentDocumentId, housingStatus, sdohConsent, contactPreference } = req.body as Record<string, unknown>;
    if (!consent || !Array.isArray(needs) || needs.length === 0) {
      return res.status(400).json({ error: "Requested services and consent are required." });
    }
    // Free text is capped and refused when it carries identifiers; no placeholder name (brief (e)5).
    const intakeText = validateIntakeText({ name, phone, situation });
    if (!intakeText.ok) return res.status(400).json({ error: intakeTextMessage(intakeText.error, req.body?.language === "es" ? "es" : "en"), field: intakeText.error.field, code: intakeText.error.code });
    const session = await getSession(req);
    let validatedStudyId: string | null = null;
    let validatedProtocolVersionId: string | null = null;
    if (studyId !== undefined || protocolVersionId !== undefined || researchConsentDocumentId !== undefined) {
      if (typeof studyId !== "string" || typeof protocolVersionId !== "string" || typeof researchConsentDocumentId !== "string" || session?.user.role !== "client") return res.status(400).json({ error: "A signed-in client and active research consent are required to link intake to a study." });
      const [scopeRows] = await db.query<RowDataPacket[]>(`SELECT s.id AS study_id, p.id AS protocol_id, d.id AS document_id
        FROM studies s JOIN study_protocol_versions p ON p.study_id = s.id AND p.id = ? AND p.status = 'active'
        JOIN consent_documents d ON d.study_id = s.id AND d.id = ? AND d.status = 'active' AND d.purpose = 'research_participation'
        WHERE s.id = ? AND s.status = 'active' LIMIT 1`, [protocolVersionId, researchConsentDocumentId, studyId]);
      if (!scopeRows[0]) return res.status(400).json({ error: "The study, protocol, or research consent is not active." });
      const [consentRows] = await db.query<RowDataPacket[]>("SELECT id FROM participant_consents WHERE participant_user_id = ? AND study_id = ? AND consent_document_id = ? AND decision = 'granted' AND withdrawn_at IS NULL ORDER BY decided_at DESC LIMIT 1", [session.user.id, studyId, researchConsentDocumentId]);
      if (!consentRows[0]) return res.status(403).json({ error: "Research participation consent must be granted before linking this intake." });
      validatedStudyId = studyId; validatedProtocolVersionId = protocolVersionId;
    }
    const created = await createCase({
      clientId: session?.user.role === "client" ? session.user.id : null,
      providerId: typeof providerId === "string" ? providerId : null,
      studyId: validatedStudyId,
      protocolVersionId: validatedProtocolVersionId,
      serviceCategory: String(needs[0]),
      priority: CASE_PRIORITIES.includes(priority as CasePriority) ? (priority as CasePriority) : "standard",
      intake: { name: intakeText.value.name, phone: intakeText.value.phone, situation: intakeText.value.situation, needs: needs.map((need) => String(need).slice(0, 120)).slice(0, 12), consent: Boolean(consent), researchConsentDocumentId: researchConsentDocumentId || null, handoff: handoff && typeof handoff === "object" ? handoff : null },
      // Housing status is SDOH data: stored only with the separate SDOH consent, never inferred.
      housingStatus: normalizeHousingStatus(housingStatus, sdohConsent),
      sdohConsent: sdohConsent === true,
      contactPreference: isContactPreference(contactPreference) ? contactPreference : null,
    });
    res.status(201).json({ success: true, referralId: created.caseNumber, caseId: created.id, estimatedFollowUp: "1–2 business days" });
  });

  // Referral status by code, no account (brief (c)5). Coarse status only; see server/referralStatus.ts.
  const referralLookupDb = db as unknown as LookupDb;
  app.get("/api/referrals/status/:code", createReferralStatusHandler({ db: referralLookupDb, limiter: new DatabaseWindowLimiter(referralLookupDb) }));

  app.get("/api/cases/mine", async (req, res) => {
    const session = await requireSession(req, res);
    if (!session) return;
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT c.*, client.display_name AS client_name, client.email AS client_email, assignee.display_name AS assigned_name
       FROM referral_cases c
       LEFT JOIN app_users client ON client.id = c.client_id
       LEFT JOIN app_users assignee ON assignee.id = c.assigned_to
       WHERE c.client_id = ? ORDER BY c.updated_at DESC`,
      [session.user.id]
    );
    res.json({ cases: rows.map(normalizeCase) });
  });

  app.get("/api/notifications", async (req, res) => {
    const session = await requireSession(req, res);
    if (!session) return;
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT e.id, e.event_type, e.created_at, c.id AS case_id, c.case_number, c.service_category
       FROM case_events e
       JOIN referral_cases c ON c.id = e.case_id
       WHERE c.client_id = ?
       ORDER BY e.created_at DESC LIMIT 50`,
      [session.user.id]
    );
    const eventLabels: Record<string, string> = {
      ACCESS_FEEDBACK_SUBMITTED: "Access feedback recorded",
      ACCESS_OUTCOME_RECORDED: "Your referral follow-up was recorded",
      ACCESS_OUTCOME_SELF_REPORTED: "Thanks for telling us how it went",
      HOUSING_STATUS_UPDATED: "Your referral information was updated",
      CONTACT_WEBFORM_SUBMIT: "Referral request submitted",
      YELLOWBOOK_ENCOUNTER_CREATED: "Your referral received a staff update",
      YELLOWBOOK_ENCOUNTER_SAVED: "Your referral record was updated",
      LONGITUDINAL_MILESTONE_CREATED: "Your care plan received a milestone update",
      LONGITUDINAL_MILESTONE_UPDATED: "Your care plan milestone was updated",
      LONGITUDINAL_MILESTONE_COMPLETED: "Your care plan milestone was completed",
    };
    const notices = session.user.role === "client" ? [
      { id: "privacy-notice-v1", title: "Privacy notice available", message: "Review how ZipShift uses your saved resources, referral history, and accessibility preferences.", createdAt: now(), link: { kind: "privacy" } as NotificationLink },
      { id: "consent-agreement-v1", title: "Consent agreement review", message: "Your consent choices remain in your control. Open your profile to review or update them.", createdAt: now() - 1000, link: { kind: "consent", consentId: "consent-agreement-v1" } as NotificationLink },
    ] : [];
    let careNotifications: LinkedNotification[] = [];
    if (session.user.specialistRole && session.mfaVerified && can(session.staff?.role, "case.view")) {
      const team = session.user.specialistRole;
      // Only cases inside the caller's own scope (caseload, team, or agency handoffs).
      const scope = scopeFor(session, "case.view");
      const [handoffRows] = await db.query<RowDataPacket[]>(`SELECT h.id, h.created_at, c.case_number, c.service_category, h.from_team FROM care_team_handoffs h JOIN referral_cases c ON c.id = h.case_id WHERE h.to_team = ? AND h.status = 'pending' AND c.status IN ('new', 'in_progress', 'pending') AND ${scope.sql} ORDER BY h.created_at ASC LIMIT 30`, [team, ...scope.params]);
      const [documentRows] = await db.query<RowDataPacket[]>(`SELECT d.id, d.updated_at, d.title, c.case_number, c.service_category FROM care_coordination_documents d JOIN referral_cases c ON c.id = d.case_id WHERE d.status IN ('draft', 'ready') AND (d.required_role IS NULL OR d.required_role = ?) AND NOT EXISTS (SELECT 1 FROM care_document_signatures s WHERE s.document_id = d.id) AND c.status IN ('new', 'in_progress', 'pending') AND ${scope.sql} ORDER BY d.updated_at ASC LIMIT 30`, [team, ...scope.params]);
      const [fileRows] = await db.query<RowDataPacket[]>(`SELECT f.id, f.uploaded_at, f.original_filename, c.case_number, c.service_category FROM case_document_files f JOIN referral_cases c ON c.id = f.case_id LEFT JOIN intake_packet_forms p ON p.id = f.packet_form_id WHERE f.status IN ('uploaded', 'review') AND (p.required_role IS NULL OR p.required_role = ?) AND c.status IN ('new', 'in_progress', 'pending') AND ${scope.sql} ORDER BY f.uploaded_at ASC LIMIT 30`, [team, ...scope.params]);
      const [signatureRows] = await db.query<RowDataPacket[]>(`SELECT a.id, a.created_at, a.file_id, c.case_number, f.original_filename FROM case_document_audit_events a JOIN case_document_files f ON f.id = a.file_id JOIN referral_cases c ON c.id = a.case_id LEFT JOIN intake_packet_forms p ON p.id = f.packet_form_id WHERE a.action = 'PDF_SIGNED_WITH_CANVAS' AND (p.required_role IS NULL OR p.required_role = ?) AND ${scope.sql} ORDER BY a.created_at DESC LIMIT 30`, [team, ...scope.params]);
      const [milestoneRows] = await db.query<RowDataPacket[]>(`SELECT m.id, m.updated_at, m.title, m.status, c.case_number, c.service_category FROM case_milestones m JOIN referral_cases c ON c.id = m.case_id WHERE m.assigned_team = ? AND m.status IN ('open', 'in_progress', 'blocked') AND ${scope.sql} ORDER BY m.updated_at ASC LIMIT 30`, [team, ...scope.params]);
      const [taskRows] = await db.query<RowDataPacket[]>(`SELECT t.id, t.updated_at, t.due_at, t.title, t.status, c.case_number FROM case_tasks t JOIN referral_cases c ON c.id = t.case_id WHERE t.assigned_team = ? AND t.status IN ('open', 'in_progress', 'blocked') AND c.status IN ('new', 'in_progress', 'pending') AND ${scope.sql} ORDER BY t.due_at IS NULL, t.due_at, t.updated_at ASC LIMIT 30`, [team, ...scope.params]);
      careNotifications = [
        ...handoffRows.map((row) => ({ id: `care-handoff-${row.id}`, title: "Privacy-controlled warm handoff", message: `${row.case_number} · Review minimum-necessary information before accepting · from ${String(row.from_team).replaceAll("_", " ")}`, createdAt: Number(row.created_at), link: { kind: "care-handoff", caseNumber: String(row.case_number), handoffId: String(row.id) } as NotificationLink })),
        ...documentRows.map((row) => ({ id: `care-document-${row.id}`, title: "Unsigned care document", message: `${row.case_number} · ${row.title}`, createdAt: Number(row.updated_at), link: { kind: "care-document", caseNumber: String(row.case_number), documentId: String(row.id) } as NotificationLink })),
        ...fileRows.map((row) => ({ id: `care-file-${row.id}`, title: "Signature required for case PDF", message: `${row.case_number} · ${row.original_filename} · Review privacy before signing`, createdAt: Number(row.uploaded_at), link: { kind: "care-file", caseNumber: String(row.case_number), fileId: String(row.id) } as NotificationLink })),
        ...signatureRows.map((row) => ({ id: `care-signature-${row.id}`, title: "Case PDF signature completed", message: `${row.case_number} · ${row.original_filename} · Signature recorded with audit hash`, createdAt: Number(row.created_at), link: { kind: "care-file", caseNumber: String(row.case_number), fileId: row.file_id ? String(row.file_id) : undefined, signed: true } as NotificationLink })),
        ...milestoneRows.map((row) => ({ id: `care-milestone-${row.id}`, title: "Milestone needs team action", message: `${row.case_number} · ${row.title} · ${String(row.status).replaceAll("_", " ")}`, createdAt: Number(row.updated_at), link: { kind: "care-milestone", caseNumber: String(row.case_number) } as NotificationLink })),
        ...taskRows.map((row) => ({ id: `care-task-${row.id}`, title: "Pending case task", message: `${row.case_number} · ${row.title}${row.due_at ? ` · Due ${new Date(Number(row.due_at)).toLocaleDateString()}` : ""}`, createdAt: Number(row.updated_at), link: { kind: "care-task", caseNumber: String(row.case_number) } as NotificationLink })),
      ];
    }
    let followUpNotifications: LinkedNotification[] = [];
    if (canRecordAccessOutcome(session.user) && session.mfaVerified && can(session.staff?.role, "outcome.record")) {
      // Referrals in the caller's scope that have gone quiet past their priority's follow-up window.
      const followScope = scopeFor(session, "outcome.record");
      const [openRows] = await db.query<RowDataPacket[]>(`SELECT c.id, c.case_number, c.service_category, c.priority, c.status, c.created_at, c.updated_at FROM referral_cases c WHERE c.status IN ('new', 'in_progress', 'pending') AND c.access_outcome IS NULL AND ${followScope.sql} ORDER BY c.updated_at ASC LIMIT 200`, followScope.params);
      const checkedAt = now();
      followUpNotifications = openRows
        .map((row) => ({ row, state: referralFollowUpState({ status: String(row.status), priority: String(row.priority), createdAt: Number(row.created_at), updatedAt: Number(row.updated_at) }, checkedAt) }))
        .filter(({ state }) => state.stale)
        .slice(0, 30)
        .map(({ row, state }) => ({ id: `follow-up-${row.id}-${state.idleDays}`, title: "Referral needs follow-up", message: `${row.case_number} · ${row.service_category} · no update in ${state.idleDays} day${state.idleDays === 1 ? "" : "s"} · record whether the person was connected`, createdAt: Number(row.updated_at), link: { kind: "follow-up", caseId: String(row.id), caseNumber: String(row.case_number) } as NotificationLink }));
    }
    let researchNotifications: LinkedNotification[] = [];
    let staffNotices: LinkedNotification[] = [];
    if (session.staff && session.mfaVerified) {
      const [noticeRows] = await db.query<RowDataPacket[]>("SELECT id, kind, message, created_at FROM staff_notifications WHERE user_id = ? AND read_at IS NULL ORDER BY created_at DESC LIMIT 30", [session.user.id]);
      staffNotices = noticeRows.map((row) => ({ id: `staff-notice-${row.id}`, title: row.kind === "break_glass" ? "Break-glass access opened" : "Staff notice", message: String(row.message), createdAt: Number(row.created_at), link: { kind: "staff-notice" } as NotificationLink }));
    }
    if (session.mfaVerified && (can(session.staff?.role, "research.study"))) {
      const membershipClause = session.user.role === "admin" ? "" : "JOIN study_memberships sm ON sm.study_id = p.study_id AND sm.user_id = ? AND sm.is_active = TRUE";
      const membershipParams = session.user.role === "admin" ? [] : [session.user.id];
      const [retentionRows] = await db.query<RowDataPacket[]>(`SELECT p.id, p.pseudonym, p.retention_until FROM research_participant_controls p ${membershipClause} WHERE p.enrollment_status = 'enrolled' AND p.retention_until IS NOT NULL AND p.retention_until <= ? ORDER BY p.retention_until ASC LIMIT 30`, [...membershipParams, now() + 30 * 24 * 60 * 60 * 1000]);
      const [consentRows] = await db.query<RowDataPacket[]>(`SELECT d.id, d.title, d.expires_at FROM consent_documents d ${session.user.role === "admin" ? "" : "JOIN study_memberships sm ON sm.study_id = d.study_id AND sm.user_id = ? AND sm.is_active = TRUE"} WHERE d.status = 'active' AND d.expires_at IS NOT NULL AND d.expires_at <= ? ORDER BY d.expires_at ASC LIMIT 30`, [...membershipParams, now() + 30 * 24 * 60 * 60 * 1000]);
      const [safetyRows] = await db.query<RowDataPacket[]>(`SELECT a.id, a.created_at, p.pseudonym FROM research_assessments a JOIN research_participant_controls p ON p.id = a.participant_control_id ${session.user.role === "admin" ? "" : "JOIN study_memberships sm ON sm.study_id = a.study_id AND sm.user_id = ? AND sm.is_active = TRUE"} WHERE a.instrument_key = 'phq9' AND a.status = 'complete' AND JSON_EXTRACT(a.response_json, '$.q9') IS NULL ORDER BY a.created_at DESC LIMIT 30`, session.user.role === "admin" ? [] : [session.user.id]);
      researchNotifications = [
        ...retentionRows.map((row) => ({ id: `research-retention-${row.id}`, title: "Retention deadline approaching", message: `${row.pseudonym} · review the study retention control by ${new Date(Number(row.retention_until)).toLocaleDateString()}`, createdAt: Number(row.retention_until), link: { kind: "research", topic: "retention", participantId: String(row.id) } as NotificationLink })),
        ...consentRows.map((row) => ({ id: `research-consent-expiry-${row.id}`, title: "Consent version nearing expiry", message: `${row.title} · review or supersede before ${new Date(Number(row.expires_at)).toLocaleDateString()}`, createdAt: Number(row.expires_at), link: { kind: "research", topic: "consent" } as NotificationLink })),
        ...safetyRows.map((row) => ({ id: `research-phq9-safety-${row.id}`, title: "PHQ-9 safety item needs review", message: `${row.pseudonym} · complete the safety-item review workflow before using the record`, createdAt: Number(row.created_at), link: { kind: "research", topic: "safety" } as NotificationLink })),
      ];
    }
    res.json({ notifications: [...notices, ...staffNotices, ...careNotifications, ...followUpNotifications, ...researchNotifications, ...rows.map((row) => ({ id: row.id, title: eventLabels[row.event_type] || "Referral update", message: `${row.service_category} · ${row.case_number}`, createdAt: Number(row.created_at), link: (/^LONGITUDINAL_MILESTONE/.test(String(row.event_type)) ? { kind: "care-plan", caseId: String(row.case_id), caseNumber: String(row.case_number) } : { kind: "referral", caseId: String(row.case_id), caseNumber: String(row.case_number), event: String(row.event_type) }) as NotificationLink }))] });
  });

  app.get("/api/emergency-resources", (_req, res) => {
    res.json({ emergency: withoutSensitiveLocations(emergencyResources as unknown as Array<Record<string, unknown>>), emergencyInstruction: "For any emergency, immediately call 911." });
  });

  // The auto-extracted county CSV (stanislaus-resources.json) is retired from the public directory:
  // its names, phones and addresses were merged or misplaced. This route now serves the structured
  // public listings, each with its own source and access date (docs/directory-sources.md).
  app.get("/api/county-resources", (_req, res) => {
    const resources = withoutSensitiveLocations(PUBLIC_DIRECTORY_LISTINGS.map(toCountyResource));
    res.json({ resources, count: resources.length, source: "Public agency and provider pages; not staff-verified", verificationStatus: "public source, not staff-verified" });
  });

  registerDirectoryRoutes(app, { store: () => db as unknown as ReportStore });

  // Directory steward queue: listing problem reports (Route to Help §6 correction route). Reports carry
  // a listing id, reason, optional redacted note and time; never a reporter, case or handoff id.
  const listingsById = new Map(ALL_DIRECTORY_LISTINGS.map((listing) => [listing.id, listing]));
  /** Resolving needs the steward's full directory scope or administration; "suggest" scopes may only read. */
  const canResolveListingReports = (session: SessionContext) => capabilityScope(session.staff?.role, "directory.edit") === "all" || can(session.staff?.role, "admin.manage");

  app.get("/api/staff/directory/reports", async (req, res) => {
    const session = await requireSession(req, res); if (!session) return;
    const filter = listingReportStatusFilter(req.query.status);
    const [rows] = await db.query<RowDataPacket[]>(`${LISTING_REPORT_SELECT}${filter.sql} ORDER BY created_at DESC LIMIT 500`);
    const reports = (rows as unknown as ListingReportRow[]).map((row) => presentListingReport(row, listingsById));
    res.json({ reports, status: filter.status, canResolve: canResolveListingReports(session) });
  });

  app.patch("/api/staff/directory/reports/:reportId", async (req, res) => {
    const session = await requireSession(req, res); if (!session) return;
    if (!canResolveListingReports(session)) return res.status(403).json({ error: "Only a directory steward or administrator can resolve listing reports.", code: "steward_only" });
    const status = (req.body as { status?: unknown } | undefined)?.status;
    if (!isListingReportStatus(status)) return res.status(400).json({ error: "Set the status to open or resolved." });
    const timestamp = now();
    const [result] = await db.execute(
      status === "resolved"
        ? "UPDATE work_items SET state = 'done', completed_at = ?, completed_by = ? WHERE id = ? AND kind = 'directory_report'"
        : "UPDATE work_items SET state = 'open', completed_at = NULL, completed_by = NULL WHERE id = ? AND kind = 'directory_report'",
      status === "resolved" ? [timestamp, session.user.id, req.params.reportId] : [req.params.reportId]
    );
    if (!(result as { affectedRows?: number }).affectedRows) return res.status(404).json({ error: "Report not found." });
    const [rows] = await db.query<RowDataPacket[]>(`${LISTING_REPORT_SELECT} AND id = ? LIMIT 1`, [req.params.reportId]);
    const row = (rows as unknown as ListingReportRow[])[0];
    res.json({ report: row ? presentListingReport(row, listingsById) : null });
  });

  app.post("/api/feedback", async (req, res) => {
    const session = await getSession(req);
    const body = req.body as { caseId?: string; accessRating?: string; barriers?: unknown; narrative?: string; source?: string };
    const accessRating = body.accessRating === "easy" || body.accessRating === "not_easy" ? body.accessRating : "";
    // Anonymous self-reports (step tracker, feedback screen) use the 13 barrier codes only.
    // Labels from older clients are still accepted as short strings; anything else is dropped.
    const barriers = Array.isArray(body.barriers)
      ? Array.from(new Set(body.barriers.filter((value): value is string => typeof value === "string" && value.length <= 40))).slice(0, ACCESS_BARRIERS.length)
      : [];
    const narrative = typeof body.narrative === "string" ? body.narrative.trim().slice(0, 2000) : "";
    const easyStepReport = body.source === "step_tracker" && accessRating === "easy";
    if (!accessRating || (!barriers.length && !narrative && !easyStepReport)) return res.status(400).json({ error: "Choose an access outcome and provide at least one barrier or note." });
    // The step tracker's self-report is structured only: barrier codes, no free text (Privacy 2, 3).
    if (body.source === "step_tracker" && (narrative || !barriers.every(isAccessBarrier))) return res.status(400).json({ error: "Step reports take barrier codes only, with no notes.", code: "structured_only" });
    // No free-text identifiers (MtR Ethics 1): notes that look like a phone number, email, SSN, or birth date are refused.
    if (narrative && containsLikelyIdentifier(narrative)) return res.status(400).json({ error: "Please take out phone numbers, emails, birth dates, or ID numbers. Notes stay anonymous.", code: "identifier_in_note" });
    if (body.caseId && !session) return res.status(401).json({ error: "Sign in is required to attach feedback to a referral." });
    const caseId = body.caseId || null;
    if (caseId && session && session.user.role !== "client" && !canAccessIdentifiedData(session.user)) return res.status(403).json({ error: RESEARCHER_FORBIDDEN_MESSAGE });
    if (caseId && session && session.user.role !== "client" && (!session.mfaVerified || !(await findScopedCase(session, caseId, "case.update")))) return res.status(404).json({ error: "Referral not found." });
    if (caseId && session?.user.role === "client") {
      const [caseRows] = await db.query<RowDataPacket[]>("SELECT id FROM referral_cases WHERE id = ? AND client_id = ? LIMIT 1", [caseId, session.user.id]);
      if (!caseRows[0]) return res.status(404).json({ error: "Referral not found." });
    }
    const createdAt = now();
    await db.execute("INSERT INTO access_feedback (id, client_id, case_id, access_rating, barriers_json, narrative, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [randomUUID(), session?.user.id || null, caseId, accessRating, JSON.stringify(barriers), narrative || null, createdAt]);
    if (session?.user.id && caseId) {
      await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [randomUUID(), caseId, session.user.id, "ACCESS_FEEDBACK_SUBMITTED", JSON.stringify({ accessRating, barriers }), "Client access feedback submitted.", createdAt]);
    }
    res.status(201).json({ ok: true, createdAt });
  });

  app.get("/api/cases/:caseId/events", async (req, res) => {
    const session = await requireSession(req, res);
    if (!session) return;
    if (!(await canAccessCase(session, req.params.caseId, "read"))) return res.status(404).json({ error: "Referral not found." });

    const paginated = req.query.limit !== undefined || req.query.cursor !== undefined;
    if (!paginated) {
      const [rows] = await db.query<RowDataPacket[]>(
        `SELECT e.event_type, e.note, e.created_at
         FROM case_events e
         WHERE e.case_id = ?
         ORDER BY e.created_at ASC, e.id ASC`,
        [req.params.caseId]
      );
      return res.json({ events: rows.map((row) => ({ eventType: row.event_type, note: row.note || null, createdAt: Number(row.created_at) })) });
    }

    const limit = parseLimit(req.query.limit, 50, 100);
    const cursor = req.query.cursor === undefined ? null : decodeEventCursor(req.query.cursor);
    if (req.query.cursor !== undefined && !cursor) return res.status(400).json({ error: "Invalid or expired cursor." });
    const params: Array<string | number> = [req.params.caseId];
    const after = cursor ? " AND (e.created_at > ? OR (e.created_at = ? AND e.id > ?))" : "";
    if (cursor) params.push(cursor.createdAt, cursor.createdAt, cursor.id);
    params.push(limit + 1);
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT e.id, e.event_type, e.note, e.created_at
       FROM case_events e
       WHERE e.case_id = ?${after}
       ORDER BY e.created_at ASC, e.id ASC
       LIMIT ?`,
      params
    );
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return res.json({
      events: page.map((row) => ({ eventType: row.event_type, note: row.note || null, createdAt: Number(row.created_at) })),
      nextCursor: rows.length > limit && last ? encodeEventCursor({ version: 1, sort: "created_at,id:asc", createdAt: Number(last.created_at), id: String(last.id) }) : null,
    });
  });

  app.get("/api/staff/cases", async (req, res) => {
    const session = await requireIdentifiedStaff(req, res);
    if (!session) return;
    const status = String(req.query.status || "");
    // Own caseload for workers, the agency's team for supervisors, own-agency handoffs for
    // partner intake, and only break-glass cases for org admins.
    const scope = scopeFor(session, "case.view");
    const clauses = [scope.sql];
    const params: unknown[] = [...scope.params];
    if (CASE_STATUSES.includes(status as CaseStatus)) {
      clauses.push("c.status = ?");
      params.push(status);
    }
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT c.*, client.display_name AS client_name, client.email AS client_email, assignee.display_name AS assigned_name
       FROM referral_cases c
       LEFT JOIN app_users client ON client.id = c.client_id
       LEFT JOIN app_users assignee ON assignee.id = c.assigned_to
       WHERE ${clauses.join(" AND ")} ORDER BY FIELD(c.priority, 'urgent', 'high', 'standard', 'low'), c.updated_at DESC`,
      params
    );
    res.json({ cases: rows.map(normalizeCase) });
  });

  app.patch("/api/staff/cases/:caseId", async (req, res) => {
    const session = await requireIdentifiedStaff(req, res);
    if (!session) return;
    const { status, priority, resolutionNotes, assignedTo } = req.body as { status?: CaseStatus; priority?: CasePriority; resolutionNotes?: string; assignedTo?: string | null };
    const editsCase = status !== undefined || priority !== undefined || resolutionNotes !== undefined;
    if (editsCase && !can(session.staff?.role, "case.update")) return res.status(403).json({ error: "Your role does not include this action.", code: "capability_required" });
    if (assignedTo !== undefined && !can(session.staff?.role, "caseload.manage")) return res.status(403).json({ error: "Only supervisors and org admins can reassign cases.", code: "capability_required" });
    // Reassignment by an org admin needs no identified access; anything else needs the case in scope.
    let caseRow: RowDataPacket | null;
    if (editsCase) caseRow = await findScopedCase(session, req.params.caseId, "case.update");
    else if (capabilityScope(session.staff?.role, "caseload.manage") === "team") caseRow = (await db.query<RowDataPacket[]>("SELECT id, agency_id, assigned_to FROM referral_cases WHERE id = ? AND agency_id = ? LIMIT 1", [req.params.caseId, session.staff?.agencyId]))[0][0] || null;
    else caseRow = (await db.query<RowDataPacket[]>("SELECT id, agency_id, assigned_to FROM referral_cases WHERE id = ? LIMIT 1", [req.params.caseId]))[0][0] || null;
    if (!caseRow) return res.status(404).json({ error: "Case not found." });
    if (editsCase && assignedTo !== undefined && capabilityScope(session.staff?.role, "caseload.manage") === "team" && caseRow.agency_id !== session.staff?.agencyId) return res.status(404).json({ error: "Case not found." });
    const updates: string[] = ["updated_at = ?"];
    const params: Array<string | number | null> = [now()];
    if (status && !isCaseStatus(status)) return res.status(400).json({ error: "Use a valid case status." });
    if (priority && !isCasePriority(priority)) return res.status(400).json({ error: "Use a valid case priority." });
    if (assignedTo !== undefined && assignedTo !== null) {
      const [assignees] = await db.query<RowDataPacket[]>("SELECT role FROM staff_memberships WHERE user_id = ? AND agency_id = ? AND is_active = TRUE LIMIT 1", [assignedTo, caseRow.agency_id || DEFAULT_AGENCY_ID]);
      if (!assignees[0] || !CASELOAD_ROLES.includes(assignees[0].role as StaffRole)) return res.status(400).json({ error: "Assign the case to an active caseworker in the case's agency." });
    }
    if (status) { updates.push("status = ?"); params.push(status); }
    if (priority) { updates.push("priority = ?"); params.push(priority); }
    if (typeof resolutionNotes === "string") { updates.push("resolution_notes = ?"); params.push(resolutionNotes); }
    if (assignedTo !== undefined) { updates.push("assigned_to = ?"); params.push(assignedTo); }
    if (status === "completed" || status === "denied" || status === "closed") { updates.push("closed_at = ?"); params.push(now()); }
    params.push(req.params.caseId);
    await db.execute(`UPDATE referral_cases SET ${updates.join(", ")} WHERE id = ?`, params);
    if (assignedTo !== undefined) {
      await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [randomUUID(), req.params.caseId, session.user.id, "CASE_REASSIGNED", JSON.stringify({ assignedTo, previousAssignee: caseRow.assigned_to || null }), "Case reassigned.", now()]);
      await recordAdminAudit(session.user.id, "CASE_REASSIGNED", "case", req.params.caseId, { assignedTo, previousAssignee: caseRow.assigned_to || null, actorRole: session.staff?.role });
    }
    if (editsCase) {
      await db.execute(
        "INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [randomUUID(), req.params.caseId, session.user.id, "CASE_STATUS_UPDATED", JSON.stringify({ status, priority }), resolutionNotes || "Case updated by staff.", now()]
      );
    }
    if (status) {
      const terminal = status === "completed" || status === "denied" || status === "closed";
      await syncCaseMilestone({ caseId: req.params.caseId, actorUserId: session.user.id, actorRole: session.user.role, milestoneType: terminal ? "outcome" : "intake", assignedTeam: "intake_specialist", title: terminal ? `Referral ${status}` : `Referral ${status.replaceAll("_", " ")}`, summary: resolutionNotes || "Progress synchronized from the referral status.", status: status === "completed" ? "completed" : terminal ? "cancelled" : status === "pending" ? "blocked" : status === "in_progress" ? "in_progress" : "open", source: { source: "referral_case", caseStatus: status } });
    }
    res.json({ success: true });
  });

  // Break-glass: an org admin opens one case for 1 hour with a typed reason. Audited, and every
  // supervisor in the case's agency is notified. The reason may not contain client identifiers.
  app.post("/api/staff/break-glass", async (req, res) => {
    const session = await requireSession(req, res);
    if (!session) return;
    if (capabilityScope(session.staff?.role, "case.view") !== "break_glass") return res.status(403).json({ error: "Break-glass access is for org admins.", code: "break_glass_only" });
    const body = req.body as { caseId?: unknown; reason?: unknown };
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (typeof body.caseId !== "string" || reason.length < 10 || reason.length > 500) return res.status(400).json({ error: "Give the case and a reason of at least 10 characters." });
    if (containsLikelyIdentifier(reason)) return res.status(400).json({ error: "Take phone numbers, emails, birth dates, or ID numbers out of the reason.", code: "identifier_in_note" });
    const [caseRows] = await db.query<RowDataPacket[]>("SELECT id, agency_id FROM referral_cases WHERE id = ? LIMIT 1", [body.caseId]);
    if (!caseRows[0]) return res.status(404).json({ error: "Case not found." });
    const timestamp = now();
    const grantId = randomUUID();
    const expiresAt = timestamp + BREAK_GLASS_TTL_MS;
    await db.execute("INSERT INTO break_glass_grants (id, user_id, case_id, reason, created_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, NULL)", [grantId, session.user.id, body.caseId, reason, timestamp, expiresAt]);
    await recordAdminAudit(session.user.id, "BREAK_GLASS_OPENED", "case", body.caseId, { grantId, reason, expiresAt, agencyId: caseRows[0].agency_id || DEFAULT_AGENCY_ID });
    const [supervisors] = await db.query<RowDataPacket[]>("SELECT user_id FROM staff_memberships WHERE agency_id = ? AND role = 'supervisor' AND is_active = TRUE", [caseRows[0].agency_id || DEFAULT_AGENCY_ID]);
    for (const supervisor of supervisors) {
      await db.execute("INSERT INTO staff_notifications (id, user_id, kind, case_id, message, created_at, read_at) VALUES (?, ?, 'break_glass', ?, ?, ?, NULL)", [randomUUID(), supervisor.user_id, body.caseId, `An org admin opened break-glass access to a case in your agency for 1 hour (${session.user.displayName}).`, timestamp]);
    }
    res.status(201).json({ grantId, expiresAt, notifiedSupervisors: supervisors.length });
  });

  // Partner intake (and other responders): handoffs addressed to the caller's own agency only.
  app.get("/api/staff/handoffs/incoming", async (req, res) => {
    const session = await requireSession(req, res);
    if (!session?.staff) return;
    const teamOnly = capabilityScope(session.staff.role, "handoff.respond") === "own_team";
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT h.id, h.case_id, h.from_team, h.to_team, h.status, h.created_at, h.from_agency_id, h.to_agency_id, c.case_number, c.service_category, c.priority, fa.name AS from_agency_name
       FROM care_team_handoffs h JOIN referral_cases c ON c.id = h.case_id LEFT JOIN agencies fa ON fa.id = h.from_agency_id
       WHERE h.to_agency_id = ? AND h.status = 'pending'${teamOnly ? " AND h.to_team = ?" : ""}
       ORDER BY FIELD(c.priority, 'urgent', 'high', 'standard', 'low'), h.created_at ASC LIMIT 100`,
      teamOnly ? [session.staff.agencyId, session.staff.team || ""] : [session.staff.agencyId]
    );
    // State-machine handoffs (PR 3) waiting on this agency: sent (acknowledge) or received (decide). Never drafts.
    const [stateRows] = await db.query<RowDataPacket[]>(
      `SELECT h.id, h.case_id, h.to_team, h.state, h.handoff_type, h.priority, h.service_category, h.sent_at, h.received_at, c.case_number, fa.name AS from_agency_name
       FROM handoffs h JOIN referral_cases c ON c.id = h.case_id LEFT JOIN agencies fa ON fa.id = h.from_agency_id
       WHERE h.to_agency_id = ? AND h.state IN ('sent', 'received')${teamOnly ? " AND h.to_team = ?" : ""}
       ORDER BY FIELD(h.priority, 'urgent', 'high', 'standard', 'low'), h.sent_at ASC LIMIT 100`,
      teamOnly ? [session.staff.agencyId, session.staff.team || ""] : [session.staff.agencyId]
    );
    res.json({
      agencyId: session.staff.agencyId,
      handoffs: [
        ...stateRows.map((row) => ({ id: row.id, source: "handoff" as const, caseId: row.case_id, caseNumber: row.case_number, serviceCategory: row.service_category ?? null, priority: row.priority, type: row.handoff_type, toTeam: row.to_team ?? null, fromAgencyName: row.from_agency_name || null, status: row.state, stateLabel: HANDOFF_STATE_LABELS[(isHandoffState(row.state) ? row.state : "sent") as HandoffState], createdAt: Number(row.sent_at ?? 0) })),
        ...rows.map((row) => ({ id: row.id, source: "care_team" as const, caseId: row.case_id, caseNumber: row.case_number, serviceCategory: row.service_category, priority: row.priority, fromTeam: row.from_team, toTeam: row.to_team, fromAgencyName: row.from_agency_name || null, status: row.status, createdAt: Number(row.created_at) })),
      ],
    });
  });

  // Outgoing handoffs this agency sent that are still open (staff home and the single handoffs list).
  app.get("/api/staff/handoffs/outgoing", async (req, res) => {
    const session = await requireSession(req, res);
    if (!session?.staff) return;
    // Workers whose scope is their own caseload see the handoffs they created; others see the agency's.
    const ownOnly = capabilityScope(session.staff.role, "handoff.create") !== "all" && capabilityScope(session.staff.role, "case.view") === "own";
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT h.id, h.case_id, h.to_team, h.state, h.handoff_type, h.priority, h.service_category, h.sent_at, h.created_at, c.case_number, ta.name AS to_agency_name
       FROM handoffs h JOIN referral_cases c ON c.id = h.case_id LEFT JOIN agencies ta ON ta.id = h.to_agency_id
       WHERE h.from_agency_id = ? AND h.state IN ('draft', 'sent', 'received', 'accepted', 'contact_made')${ownOnly ? " AND h.created_by = ?" : ""}
       ORDER BY FIELD(h.priority, 'urgent', 'high', 'standard', 'low'), h.created_at ASC LIMIT 100`,
      ownOnly ? [session.staff.agencyId, session.user.id] : [session.staff.agencyId]
    );
    res.json({
      agencyId: session.staff.agencyId,
      handoffs: rows.map((row) => ({ id: row.id, source: "handoff" as const, caseId: row.case_id, caseNumber: row.case_number, serviceCategory: row.service_category ?? null, priority: row.priority, type: row.handoff_type, toTeam: row.to_team ?? null, toAgencyName: row.to_agency_name || null, status: row.state, stateLabel: HANDOFF_STATE_LABELS[(isHandoffState(row.state) ? row.state : "sent") as HandoffState], createdAt: Number(row.sent_at ?? row.created_at ?? 0) })),
    });
  });

  // ── Handoffs: state machine, owners, timers, work items, partner acknowledgement (spec §2, PR 3) ──
  // Every route here is in server/routePolicy.ts. Scope is checked per handoff: partner intake sees
  // only handoffs addressed to its agency, and anything out of scope answers 404.
  const providerIndex = new Map((providersData as ProviderRecord[]).map((record) => [record.record_id, record]));
  const HANDOFF_SELECT = `SELECT h.*, c.case_number, c.contact_preference, c.intake_json, c.created_at AS case_created_at, c.housing_status AS case_housing_status, c.sdoh_consent AS case_sdoh_consent,
      fa.name AS from_agency_name, ta.name AS to_agency_name, ta.agency_type AS to_agency_type, ta.dsa_status AS to_dsa_status, ta.ack_mode AS to_ack_mode
    FROM handoffs h JOIN referral_cases c ON c.id = h.case_id LEFT JOIN agencies fa ON fa.id = h.from_agency_id LEFT JOIN agencies ta ON ta.id = h.to_agency_id`;
  const agencyFromRow = (row: Record<string, any>): AgencyInfo => (row.to_agency_id && row.to_agency_name ? { id: String(row.to_agency_id), name: String(row.to_agency_name), agencyType: String(row.to_agency_type || "program"), dsaStatus: String(row.to_dsa_status || "none"), ackMode: String(row.to_ack_mode || "on_platform") } : null);
  const isSafeId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9-]{1,64}$/.test(value);
  const loadHandoffRow = async (handoffId: string) => {
    const [rows] = await db.query<RowDataPacket[]>(`${HANDOFF_SELECT} WHERE h.id = ? LIMIT 1`, [handoffId]);
    return (rows[0] as HandoffRow | undefined) ?? null;
  };
  type VisibleHandoff = { row: HandoffRow; kinds: Set<TransitionActor>; receivingAgency: AgencyInfo; offPlatform: boolean };
  /** The handoff when this staff member may see it, else null (the route answers 404 and never reveals it exists). */
  const visibleHandoff = async (session: SessionContext, handoffId: unknown): Promise<VisibleHandoff | null> => {
    if (!session.staff || !isSafeId(handoffId)) return null;
    const row = await loadHandoffRow(handoffId);
    if (!row) return null;
    return handoffVisibility(session, row);
  };
  const handoffVisibility = async (session: SessionContext, row: HandoffRow): Promise<VisibleHandoff | null> => {
    if (!session.staff) return null;
    const receiver = isReceiver(session.staff, row);
    // Partner intake reaches a case only through handoffs to its own agency, and sees only those handoffs.
    const partnerOnly = capabilityScope(session.staff.role, "case.view") === "agency_handoffs";
    const caseVisible = !partnerOnly && Boolean(await findScopedCase(session, String(row.case_id), "case.view"));
    if (!receiver && !caseVisible) return null;
    const caseInSenderScope = caseVisible && Boolean(await findScopedCase(session, String(row.case_id), "handoff.create"));
    const receivingAgency = agencyFromRow(row);
    return { row, kinds: actorKinds(session.staff, row, { caseInSenderScope }), receivingAgency, offPlatform: !receivingOnPlatform(receivingAgency) };
  };
  const presentVisible = (entry: VisibleHandoff) => presentHandoff(entry.row, {
    actions: availableActions(entry.row.state as HandoffState, entry.kinds, entry.offPlatform),
    caseNumber: entry.row.case_number ?? null,
    fromAgencyName: entry.row.from_agency_name ?? null,
    toAgencyName: entry.row.to_agency_name ?? null,
    providerName: entry.row.provider_id ? providerIndex.get(String(entry.row.provider_id))?.org_name ?? null : null,
  });

  const insertWorkItem = async (connection: { execute: (sql: string, params: Array<string | number | null>) => Promise<unknown> }, row: HandoffRow, item: PlannedWorkItem, timestamp: number) => {
    await connection.execute(
      "INSERT INTO work_items (id, source_type, source_id, case_id, kind, owner_user_id, owner_agency_id, owner_role, owner_team, state, due_at, escalate_at, payload_json, created_at) VALUES (?, 'handoff', ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)",
      [randomUUID(), row.id, row.case_id, item.kind, item.ownerUserId, item.ownerAgencyId, item.ownerRole, item.ownerTeam, item.dueAt, item.escalateAt, JSON.stringify(item.payload), timestamp]
    );
  };

  type TransitionRequest = { row: HandoffRow; input: TransitionInput; actorKind: TransitionActor | "ack_link"; actorUserId: string | null; actorRole: string; receivingAgency: AgencyInfo };
  type TransitionResult = { ok: true; replayed: boolean; row: HandoffRow } | { ok: false; status: number; error: string; code: string };
  const HANDOFF_TIMESTAMP_FIELDS = ["created_at", "sent_at", "received_at", "accepted_at", "declined_at", "contact_made_at", "service_started_at", "dead_end_at", "withdrawn_at", "lost_contact_at"];
  class HandoffConflictError extends Error {}

  /**
   * Applies one requested step (or the received+decision composite) atomically: the state and
   * its timestamp (set once), an append-only handoff_events row with the build ID and the
   * mappings, and the work items. Then, outside the transaction like the rest of the app, the
   * access-outcome ledger, the case status the code lookup reads, and the handoff milestone.
   */
  const applyHandoffTransition = async ({ row, input, actorKind, actorUserId, actorRole, receivingAgency }: TransitionRequest): Promise<TransitionResult> => {
    const from = (isHandoffState(row.state) ? row.state : "draft") as HandoffState;
    const to = input.to;
    const steps = planTransitionSteps(from, to);
    if (!steps) return { ok: false, status: 409, error: `A handoff that is ${HANDOFF_STATE_LABELS[from].toLowerCase()} cannot move to ${HANDOFF_STATE_LABELS[to].toLowerCase()}.`, code: "invalid_transition" };
    if (input.idempotencyKey) {
      const [existing] = await db.query<RowDataPacket[]>("SELECT id FROM handoff_events WHERE handoff_id = ? AND idempotency_key = ? LIMIT 1", [row.id, input.idempotencyKey]);
      if (existing[0]) return { ok: true, replayed: true, row: (await loadHandoffRow(row.id)) ?? row };
    }
    const timestamp = now();
    const at = input.occurredAt ?? timestamp;
    if (at > timestamp + 60_000) return { ok: false, status: 400, error: "This step cannot be dated in the future.", code: "invalid_date" };
    const latest = Math.max(...HANDOFF_TIMESTAMP_FIELDS.map((field) => Number(row[field] || 0)));
    if (at < latest) return { ok: false, status: 400, error: "This step cannot be dated before the step it follows.", code: "invalid_date" };
    if (to === "service_started" && at < Number(row.case_created_at || 0)) return { ok: false, status: 400, error: "The service start cannot be before the referral was made.", code: "invalid_date" };
    if (to === "lost_contact") {
      // Suggested once a follow-up is overdue; never set automatically, never before a timer is breached.
      const [overdue] = await db.query<RowDataPacket[]>("SELECT id FROM work_items WHERE source_type = 'handoff' AND source_id = ? AND state = 'open' AND kind <> 'directory_report' AND due_at IS NOT NULL AND due_at < ? LIMIT 1", [row.id, timestamp]);
      if (!overdue[0]) return { ok: false, status: 409, error: "Lost contact can be recorded only after a follow-up for this handoff is overdue.", code: "lost_contact_too_early" };
    }
    let current = from;
    let working: HandoffRow = { ...row };
    try {
      await withMySqlTransaction(db, async (connection) => {
        for (let index = 0; index < steps.length; index += 1) {
          const step = steps[index];
          const column = STATE_TIMESTAMP_COLUMN[step];
          const sets = ["state = ?", `${column} = ?`, "updated_at = ?", "version = version + 1"];
          const values: Array<string | number | null> = [step, at, timestamp];
          const stepReason = step === to ? input.reason : null;
          if (step === "declined") { sets.push("decline_reason = ?"); values.push(stepReason); }
          if (step === "dead_end") { sets.push("dead_end_reason = ?"); values.push(stepReason); }
          if (step === "withdrawn") { sets.push("withdrawn_by = ?"); values.push(stepReason); }
          if (step === "closed") { sets.push("close_reason = ?", "closed_from = ?"); values.push(stepReason ?? current, current); }
          const [result] = await connection.execute(`UPDATE handoffs SET ${sets.join(", ")} WHERE id = ? AND state = ? AND ${column} IS NULL`, [...values, row.id, current]);
          if (!(result as { affectedRows?: number }).affectedRows) throw new HandoffConflictError();
          working = { ...working, state: step, [column]: at, ...(step === "declined" ? { decline_reason: stepReason } : {}), ...(step === "dead_end" ? { dead_end_reason: stepReason } : {}), ...(step === "withdrawn" ? { withdrawn_by: stepReason } : {}), ...(step === "closed" ? { close_reason: stepReason ?? current, closed_from: current } : {}) };
          const mapping = mapStoredHandoff({ state: step, closedFrom: step === "closed" ? current : null, withdrawnBy: working.withdrawn_by ?? null });
          await connection.execute(
            "INSERT INTO handoff_events (id, handoff_id, case_id, from_state, to_state, reason, confirmation, actor_user_id, actor_role, actor_kind, occurred_at, recorded_at, build_id, idempotency_key, mapping_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [randomUUID(), row.id, row.case_id, current, step, stepReason, actorKind === "sender_confirmed" || actorKind === "client" ? input.confirmation : null, actorUserId, actorRole, actorKind, at, timestamp, currentBuildId(), index === steps.length - 1 ? input.idempotencyKey : null, JSON.stringify({ ...mapping, reliabilityStatus: HANDOFF_CODE_RELIABILITY })]
          );
          const [openItems] = await connection.query<RowDataPacket[]>("SELECT id, kind FROM work_items WHERE source_type = 'handoff' AND source_id = ? AND state = 'open'", [row.id]);
          for (const item of openItems) if (completesWorkItem(String(item.kind), step)) await connection.execute("UPDATE work_items SET state = 'done', completed_at = ?, completed_by = ? WHERE id = ? AND state = 'open'", [timestamp, actorUserId, item.id]);
          for (const item of workItemsForState(working, step, at, { receivingAgency })) await insertWorkItem(connection, working, item, timestamp);
          current = step;
        }
      });
    } catch (error) {
      if (error instanceof HandoffConflictError) return { ok: false, status: 409, error: "This handoff changed while you were working on it. Reload it and try again.", code: "stale_state" };
      if (input.idempotencyKey && (error as { code?: string })?.code === "ER_DUP_ENTRY") return { ok: true, replayed: true, row: (await loadHandoffRow(row.id)) ?? row };
      throw error;
    }

    // Downstream writes, so nobody enters them twice (spec §4).
    const caseId = String(row.case_id);
    const final = steps[steps.length - 1];
    const mapping = mapStoredHandoff({ state: final, closedFrom: final === "closed" ? (working.closed_from as HandoffState) : null, withdrawnBy: working.withdrawn_by ?? null });
    // The code lookup reads referral_cases: open steps move a new case to in progress; it never sees the agency or the reason.
    if (mapping.lookup === "in_progress") await db.execute("UPDATE referral_cases SET status = 'in_progress', updated_at = ? WHERE id = ? AND status = 'new'", [timestamp, caseId]);
    if (final !== "closed" && mapping.ledger) {
      const barrier = ledgerBarrierFor(final, input.reason, input.barrier);
      await recordAccessOutcome({
        caseId,
        value: { outcome: mapping.ledger, barriers: barrier ? [barrier] : [], connectedAt: final === "service_started" ? at : null },
        source: "staff",
        actorUserId,
        actorRole,
        housingStatus: row.case_sdoh_consent ? row.case_housing_status || null : null,
        milestoneUserId: String(row.created_by),
      });
    } else {
      await db.execute("UPDATE referral_cases SET updated_at = ? WHERE id = ?", [timestamp, caseId]);
    }
    await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, build_id, created_at) VALUES (?, ?, ?, 'HANDOFF_UPDATED', ?, ?, ?, ?)", [randomUUID(), caseId, actorUserId, JSON.stringify({ handoffId: row.id, state: final }), "Referral update recorded.", currentBuildId(), timestamp]);
    await syncCaseMilestone({
      caseId,
      actorUserId: actorUserId ?? String(row.created_by),
      actorRole,
      milestoneType: "handoff",
      assignedTeam: (isSpecialistRole(row.to_team) ? row.to_team : "care_coordinator") as SpecialistRole,
      title: `Handoff ${HANDOFF_STATE_LABELS[final].toLowerCase()}`,
      summary: `${HANDOFF_TYPE_LABELS[(isHandoffType(row.handoff_type) ? row.handoff_type : "cold") as HandoffType].label}: ${HANDOFF_STATE_LABELS[final].toLowerCase()}.`,
      status: final === "service_started" || final === "closed" ? "completed" : OUTCOME_HANDOFF_STATES.includes(final) ? "blocked" : "in_progress",
      source: { handoffId: row.id, state: final },
    });
    return { ok: true, replayed: false, row: (await loadHandoffRow(row.id)) ?? working };
  };

  app.get("/api/staff/cases/:caseId/handoffs", async (req, res) => {
    const session = await requireSession(req, res); if (!session?.staff) return;
    if (!isSafeId(req.params.caseId)) return res.status(404).json({ error: "Case not found." });
    const [rows] = await db.query<RowDataPacket[]>(`${HANDOFF_SELECT} WHERE h.case_id = ? ORDER BY h.sequence_no ASC, h.created_at ASC`, [req.params.caseId]);
    const visible: VisibleHandoff[] = [];
    for (const row of rows) { const entry = await handoffVisibility(session, row as HandoffRow); if (entry) visible.push(entry); }
    if (!visible.length && !(await findScopedCase(session, req.params.caseId, "case.view"))) return res.status(404).json({ error: "Case not found." });
    res.json({ handoffs: visible.map(presentVisible), reliability: { status: HANDOFF_CODE_RELIABILITY, note: PROVISIONAL_CODE_LABEL, gate: RELIABILITY_GATE } });
  });

  // Named so the intake handoff route (server/intakeFormRoutes.ts) reuses the same validation, timers and audit.
  const createStaffHandoff = async (req: Request, res: Response) => {
    const session = await requireSession(req, res); if (!session?.staff) return;
    const staff = session.staff;
    if (!(await requireScopedCase(session, res, req.params.caseId, "handoff.create", "Case not found."))) return;
    const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;
    if (!isHandoffType(body.type)) return res.status(400).json({ error: "Choose the handoff type: self, cold, warm, accompanied, or closed loop." });
    const [caseRows] = await db.query<RowDataPacket[]>("SELECT id, provider_id, service_category, priority FROM referral_cases WHERE id = ? LIMIT 1", [req.params.caseId]);
    const caseRow = caseRows[0];
    if (!caseRow) return res.status(404).json({ error: "Case not found." });
    const requestedProvider = typeof body.providerId === "string" && body.providerId.trim() ? body.providerId.trim() : null;
    const provider = requestedProvider ? providerIndex.get(requestedProvider) ?? null : null;
    if (requestedProvider && !provider) return res.status(400).json({ error: "Choose a listing from the directory." });
    let receivingAgency: AgencyInfo = null;
    if (body.toAgencyId !== undefined && body.toAgencyId !== null && body.toAgencyId !== "") {
      if (!isSafeId(body.toAgencyId)) return res.status(400).json({ error: "Choose a receiving agency." });
      const [agencyRows] = await db.query<RowDataPacket[]>("SELECT id, name, agency_type, dsa_status, ack_mode FROM agencies WHERE id = ? AND is_active = TRUE LIMIT 1", [body.toAgencyId]);
      if (!agencyRows[0]) return res.status(400).json({ error: "Choose an active receiving agency." });
      receivingAgency = { id: String(agencyRows[0].id), name: String(agencyRows[0].name), agencyType: String(agencyRows[0].agency_type), dsaStatus: String(agencyRows[0].dsa_status), ackMode: String(agencyRows[0].ack_mode) };
    }
    if (!receivingAgency && !provider) return res.status(400).json({ error: "Choose a receiving agency or a directory listing." });
    const toTeam = body.toTeam === undefined || body.toTeam === null || body.toTeam === "" ? null : isStaffTeam(body.toTeam) ? body.toTeam : undefined;
    if (toTeam === undefined) return res.status(400).json({ error: "Unsupported receiving team." });
    if (toTeam && !receivingAgency) return res.status(400).json({ error: "A receiving team needs a receiving agency." });
    const nextStep = body.nextStep === undefined || body.nextStep === null || body.nextStep === "" ? null : isNextStep(body.nextStep) ? body.nextStep : undefined;
    if (nextStep === undefined) return res.status(400).json({ error: "Choose a next step from the list." });
    const onboardedPartner = Boolean(receivingAgency) && receivingAgency!.agencyType === "partner" && receivingAgency!.ackMode === "on_platform";
    if (body.type === "closed_loop" && !onboardedPartner) return res.status(400).json({ error: "A closed-loop referral goes to an onboarded partner agency with a status-return process." });
    let previousHandoffId: string | null = null;
    if (body.previousHandoffId !== undefined && body.previousHandoffId !== null && body.previousHandoffId !== "") {
      const [previous] = isSafeId(body.previousHandoffId) ? await db.query<RowDataPacket[]>("SELECT id FROM handoffs WHERE id = ? AND case_id = ? LIMIT 1", [body.previousHandoffId, req.params.caseId]) : [[] as RowDataPacket[]];
      if (!previous[0]) return res.status(400).json({ error: "The earlier handoff is not on this case." });
      previousHandoffId = String(previous[0].id);
    }
    const research = deriveResearchCode(body.type, { eligibilityConfirmed: body.eligibilityConfirmed === true, capacityConfirmed: body.capacityConfirmed === true });
    const [countRows] = await db.query<RowDataPacket[]>("SELECT COUNT(*) AS count FROM handoffs WHERE case_id = ?", [req.params.caseId]);
    const id = randomUUID();
    const timestamp = now();
    const priority = isCasePriority(body.priority) ? body.priority : isCasePriority(caseRow.priority) ? caseRow.priority : "standard";
    const serviceCategory = String(provider?.service_category || caseRow.service_category || "").slice(0, 120) || null;
    // Loop tracking is on for any type sent to an onboarded partner.
    const loopTracking = onboardedPartner;
    await db.execute(
      "INSERT INTO handoffs (id, case_id, sequence_no, previous_handoff_id, handoff_type, research_code, research_subtype, state, priority, service_category, provider_id, from_agency_id, to_agency_id, to_team, loop_tracking, eligibility_confirmed, capacity_confirmed, share_identifiers_consent, next_step, created_by, created_at, updated_at, version) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)",
      [id, req.params.caseId, Number(countRows[0]?.count || 0) + 1, previousHandoffId, body.type, research.code, research.subtype, priority, serviceCategory, provider?.record_id ?? null, staff.agencyId, receivingAgency?.id ?? null, toTeam, loopTracking, body.eligibilityConfirmed === true, body.capacityConfirmed === true, body.shareIdentifiersConsent === true, nextStep, session.user.id, timestamp, timestamp]
    );
    await db.execute(
      "INSERT INTO handoff_events (id, handoff_id, case_id, from_state, to_state, reason, confirmation, actor_user_id, actor_role, actor_kind, occurred_at, recorded_at, build_id, idempotency_key, mapping_json) VALUES (?, ?, ?, NULL, 'draft', NULL, NULL, ?, ?, 'sender', ?, ?, ?, NULL, ?)",
      [randomUUID(), id, req.params.caseId, session.user.id, staff.role, timestamp, timestamp, currentBuildId(), JSON.stringify({ ...mapHandoffState("draft"), reliabilityStatus: HANDOFF_CODE_RELIABILITY })]
    );
    let row = await loadHandoffRow(id);
    if (!row) return res.status(500).json({ error: "The handoff could not be saved." });
    if (body.send !== false) {
      const sent = await applyHandoffTransition({ row, input: { to: "sent", reason: null, confirmation: null, barrier: null, occurredAt: null, idempotencyKey: null }, actorKind: "sender", actorUserId: session.user.id, actorRole: staff.role, receivingAgency });
      if (!sent.ok) return res.status(sent.status).json({ error: sent.error, code: sent.code });
      row = sent.row;
    }
    res.locals.auditTargetId = id;
    const entry = await handoffVisibility(session, row);
    res.status(201).json({ handoff: entry ? presentVisible(entry) : presentHandoff(row) });
  };
  app.post("/api/staff/cases/:caseId/handoffs", createStaffHandoff);

  // Fillable intake forms: draft → client/staff signatures → filled official PDF → handoff (docs/intake-pdf-flow.md).
  const intakeForms = registerIntakeFormRoutes(app, {
    db, now, requireCareTeam, requireScopedCase, clinicalFormAllowed, isClinicalTeam, storagePut, storageGet, createStaffHandoff,
    fetchBlankForm: async (req, fileName) => {
      const host = req ? String(req.headers["x-forwarded-host"] || req.headers.host || "") : String(process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || "");
      if (!host || !/^[A-Za-z0-9.-]+(:\d+)?$/.test(host) || !/^[A-Za-z0-9._-]+\.pdf$/.test(fileName)) return null;
      const protocol = req && !String(req.headers["x-forwarded-proto"] || "").includes("https") && /^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? "http" : "https";
      const response = await fetch(`${protocol}://${host}/forms/intake/${fileName}`);
      if (!response.ok) return null;
      const bytes = new Uint8Array(await response.arrayBuffer());
      return Buffer.from(bytes.subarray(0, 4)).toString() === "%PDF" ? bytes : null;
    },
  });

  app.get("/api/staff/handoffs/:handoffId", async (req, res) => {
    const session = await requireSession(req, res); if (!session) return;
    const entry = await visibleHandoff(session, req.params.handoffId);
    if (!entry) return res.status(404).json({ error: "Handoff not found." });
    const [events] = await db.query<RowDataPacket[]>("SELECT from_state, to_state, reason, confirmation, actor_role, actor_kind, occurred_at, recorded_at FROM handoff_events WHERE handoff_id = ? ORDER BY recorded_at ASC, occurred_at ASC", [entry.row.id]);
    res.json({ handoff: presentVisible(entry), events: events.map((event) => ({ from: event.from_state || null, to: event.to_state, reason: event.reason || null, confirmation: event.confirmation || null, actorRole: event.actor_role || null, actorKind: event.actor_kind, occurredAt: Number(event.occurred_at), recordedAt: Number(event.recorded_at) })) });
  });

  app.post("/api/staff/handoffs/:handoffId/transitions", async (req, res) => {
    const session = await requireSession(req, res); if (!session?.staff) return;
    const entry = await visibleHandoff(session, req.params.handoffId);
    if (!entry) return res.status(404).json({ error: "Handoff not found." });
    const parsed = parseTransitionInput(req.body, ACCESS_BARRIERS);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    // An offline retry of a step that already landed answers 200 with the current handoff, not 409.
    if (parsed.value.idempotencyKey) {
      const [existing] = await db.query<RowDataPacket[]>("SELECT id FROM handoff_events WHERE handoff_id = ? AND idempotency_key = ? LIMIT 1", [entry.row.id, parsed.value.idempotencyKey]);
      if (existing[0]) return res.status(200).json({ handoff: presentVisible(entry), replayed: true });
    }
    const from = entry.row.state as HandoffState;
    if (!planTransitionSteps(from, parsed.value.to)) return res.status(409).json({ error: `A handoff that is ${HANDOFF_STATE_LABELS[from].toLowerCase()} cannot move to ${HANDOFF_STATE_LABELS[parsed.value.to].toLowerCase()}.`, code: "invalid_transition" });
    const actor = chooseActor(parsed.value.to, from, entry.kinds, parsed.value.confirmation, entry.offPlatform);
    if (!actor) {
      const senderCouldConfirm = entry.kinds.has("sender_confirmed") && senderMayConfirm(parsed.value.to, entry.offPlatform) && !parsed.value.confirmation;
      return res.status(403).json({ error: senderCouldConfirm ? "Say how you confirmed this step (phone, email, in person, or client report)." : "This step belongs to the other side of the handoff.", code: senderCouldConfirm ? "confirmation_required" : "not_transition_owner" });
    }
    const result = await applyHandoffTransition({ row: entry.row, input: parsed.value, actorKind: actor, actorUserId: session.user.id, actorRole: session.staff.role, receivingAgency: entry.receivingAgency });
    if (!result.ok) return res.status(result.status).json({ error: result.error, code: result.code });
    res.locals.auditTargetId = entry.row.id;
    const updated = await handoffVisibility(session, result.row);
    res.status(result.replayed ? 200 : 201).json({ handoff: updated ? presentVisible(updated) : presentHandoff(result.row), replayed: result.replayed });
  });

  app.get("/api/staff/handoffs/:handoffId/packet", async (req, res) => {
    const session = await requireSession(req, res); if (!session) return;
    const entry = await visibleHandoff(session, req.params.handoffId);
    if (!entry) return res.status(404).json({ error: "Handoff not found." });
    const provider = entry.row.provider_id ? providerIndex.get(String(entry.row.provider_id)) ?? null : null;
    res.locals.auditTargetId = entry.row.id;
    res.json({ packet: { ...buildHandoffPacket({ row: entry.row, caseNumber: String(entry.row.case_number), contactPreference: entry.row.contact_preference, intake: parseJson<Record<string, unknown>>(entry.row.intake_json, {}), provider, receivingAgency: entry.receivingAgency, sendingAgencyName: entry.row.from_agency_name ?? null }), intakeDocuments: await intakeForms.handoffIntakeDocuments(String(entry.row.id)) } });
  });

  app.get("/api/staff/handoffs/:handoffId/try-next", async (req, res) => {
    const session = await requireSession(req, res); if (!session) return;
    const entry = await visibleHandoff(session, req.params.handoffId);
    if (!entry || !entry.kinds.has("sender")) return res.status(404).json({ error: "Handoff not found." });
    res.json({ alternates: tryNextAlternates(withoutSensitiveLocations(providersData as ProviderRecord[]) as ProviderRecord[], { providerId: entry.row.provider_id ?? null, serviceCategory: entry.row.service_category ?? null }), order: "alphabetical; never ranked" });
  });

  app.post("/api/staff/handoffs/:handoffId/ack-link", async (req, res) => {
    const session = await requireSession(req, res); if (!session) return;
    const entry = await visibleHandoff(session, req.params.handoffId);
    if (!entry || !entry.kinds.has("sender")) return res.status(404).json({ error: "Handoff not found." });
    if (!entry.offPlatform) return res.status(409).json({ error: "This agency acknowledges handoffs in ZipShift, so it does not need a link.", code: "on_platform_agency" });
    if (!["sent", "received"].includes(String(entry.row.state))) return res.status(409).json({ error: "A link can be sent only while the handoff waits for acknowledgement or a decision.", code: "invalid_transition" });
    const token = newOpaqueToken();
    const timestamp = now();
    await db.execute("UPDATE handoff_ack_links SET revoked_at = ? WHERE handoff_id = ? AND used_at IS NULL AND revoked_at IS NULL", [timestamp, entry.row.id]);
    await db.execute("INSERT INTO handoff_ack_links (id, handoff_id, token_hash, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)", [randomUUID(), entry.row.id, hashToken(token), session.user.id, timestamp, timestamp + ACK_LINK_TTL_MS]);
    res.locals.auditTargetId = entry.row.id;
    res.status(201).json({ url: `${publicOrigin(req)}/?ack=${encodeURIComponent(token)}`, expiresAt: timestamp + ACK_LINK_TTL_MS, singleUse: true });
  });

  /** Public acknowledgement link: referral code, service and sending agency only. No client identifiers. */
  const loadAckLink = async (token: unknown) => {
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{32,128}$/.test(token)) return null;
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT l.id AS link_id, l.expires_at AS link_expires_at, l.used_at AS link_used_at, l.revoked_at AS link_revoked_at, h.*, c.case_number, c.created_at AS case_created_at, c.housing_status AS case_housing_status, c.sdoh_consent AS case_sdoh_consent,
         fa.name AS from_agency_name, ta.name AS to_agency_name, ta.agency_type AS to_agency_type, ta.dsa_status AS to_dsa_status, ta.ack_mode AS to_ack_mode
       FROM handoff_ack_links l JOIN handoffs h ON h.id = l.handoff_id JOIN referral_cases c ON c.id = h.case_id LEFT JOIN agencies fa ON fa.id = h.from_agency_id LEFT JOIN agencies ta ON ta.id = h.to_agency_id
       WHERE l.token_hash = ? LIMIT 1`,
      [hashToken(token)]
    );
    return (rows[0] as HandoffRow | undefined) ?? null;
  };
  const ackLinkUsable = (row: HandoffRow, nowMs: number) => !row.link_used_at && !row.link_revoked_at && Number(row.link_expires_at) > nowMs;
  const presentAckLink = (row: HandoffRow) => ({
    referralCode: String(row.case_number),
    serviceRequested: row.service_category ?? null,
    sendingAgency: row.from_agency_name ?? null,
    state: HANDOFF_STATE_LABELS[(isHandoffState(row.state) ? row.state : "sent") as HandoffState],
    expiresAt: Number(row.link_expires_at),
    actions: (["acknowledge", "accept", "decline"] as AckLinkAction[]).filter((action) => Boolean(planTransitionSteps(row.state as HandoffState, ACK_ACTION_TARGET[action]))),
    declineReasons: DECLINE_REASONS,
    note: "Sign in to ZipShift to open the referral packet. This link works once.",
  });

  app.get("/api/handoff-ack/:token", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const row = await loadAckLink(req.params.token);
    if (!row) return res.status(404).json({ error: "This link is not valid.", code: "ack_link_invalid" });
    res.locals.auditTargetId = row.id;
    if (!ackLinkUsable(row, now())) return res.status(410).json({ error: "This link has already been used or has expired. Ask the sender for a new one.", code: "ack_link_spent" });
    res.json({ referral: presentAckLink(row) });
  });

  app.post("/api/handoff-ack/:token", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const row = await loadAckLink(req.params.token);
    if (!row) return res.status(404).json({ error: "This link is not valid.", code: "ack_link_invalid" });
    res.locals.auditTargetId = row.id;
    const timestamp = now();
    if (!ackLinkUsable(row, timestamp)) return res.status(410).json({ error: "This link has already been used or has expired. Ask the sender for a new one.", code: "ack_link_spent" });
    const action = (req.body as { action?: unknown })?.action;
    if (!(ACK_LINK_ACTIONS as readonly unknown[]).includes(action)) return res.status(400).json({ error: "Choose acknowledge, accept, or decline." });
    const parsed = parseTransitionInput({ to: ACK_ACTION_TARGET[action as AckLinkAction], reason: (req.body as { reason?: unknown }).reason }, ACCESS_BARRIERS);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    if (!planTransitionSteps(row.state as HandoffState, parsed.value.to)) return res.status(409).json({ error: "This referral has already moved on. Ask the sender for an update.", code: "invalid_transition" });
    // Single use: the first action spends the link, whatever it is.
    const [spent] = await db.execute("UPDATE handoff_ack_links SET used_at = ?, used_action = ? WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ?", [timestamp, action, row.link_id, timestamp]);
    if (!(spent as { affectedRows?: number }).affectedRows) return res.status(410).json({ error: "This link has already been used or has expired. Ask the sender for a new one.", code: "ack_link_spent" });
    const result = await applyHandoffTransition({ row, input: parsed.value, actorKind: "ack_link", actorUserId: null, actorRole: "partner_ack_link", receivingAgency: agencyFromRow(row) });
    if (!result.ok) return res.status(result.status).json({ error: result.error, code: result.code });
    res.json({ referral: { ...presentAckLink({ ...result.row, link_expires_at: row.link_expires_at }), actions: [] }, recorded: HANDOFF_STATE_LABELS[result.row.state as HandoffState] });
  });

  // Owned work items for "My day" (PR 4 builds the screen): overdue first. Supervisors also get
  // the team queue of items past 2x their timer. No per-worker rates, ever.
  app.get("/api/staff/work-items", async (req, res) => {
    const session = await requireSession(req, res); if (!session?.staff) return;
    const staff = session.staff;
    const timestamp = now();
    const respond = capabilityScope(staff.role, "handoff.respond");
    const ownerClauses = ["w.owner_user_id = ?"];
    const params: Array<string | number> = [staff.userId];
    if (respond) {
      ownerClauses.push(respond === "own_team" ? "(w.owner_user_id IS NULL AND w.owner_role IS NULL AND w.owner_agency_id = ? AND w.owner_team = ?)" : "(w.owner_user_id IS NULL AND w.owner_role IS NULL AND w.owner_agency_id = ?)");
      params.push(staff.agencyId);
      if (respond === "own_team") params.push(staff.team || "");
    }
    const ITEM_SELECT = "SELECT w.id, w.kind, w.case_id, w.source_id, w.due_at, w.escalate_at, w.owner_user_id, w.owner_agency_id, c.case_number, h.state AS handoff_state, h.priority FROM work_items w LEFT JOIN referral_cases c ON c.id = w.case_id LEFT JOIN handoffs h ON h.id = w.source_id";
    const [mine] = await db.query<RowDataPacket[]>(`${ITEM_SELECT} WHERE w.state = 'open' AND w.kind <> 'directory_report' AND (${ownerClauses.join(" OR ")}) ORDER BY w.due_at ASC LIMIT 200`, params);
    const present = (row: RowDataPacket, withCase: boolean) => ({
      id: row.id, kind: row.kind, label: WORK_ITEM_LABELS[String(row.kind) as WorkItemKind] ?? String(row.kind), handoffId: row.source_id, caseId: row.case_id ?? null,
      caseNumber: withCase ? row.case_number ?? null : null, handoffState: row.handoff_state ?? null, priority: row.priority ?? null,
      dueAt: row.due_at === null ? null : Number(row.due_at), overdue: row.due_at !== null && Number(row.due_at) <= timestamp,
      escalated: row.escalate_at !== null && Number(row.escalate_at) <= timestamp,
    });
    const items = mine.map((row) => present(row, true)).sort((a, b) => Number(b.overdue) - Number(a.overdue) || (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity));
    let teamQueue: ReturnType<typeof present>[] = [];
    const teamScope = capabilityScope(staff.role, "team.view");
    if (teamScope) {
      const [rows] = await db.query<RowDataPacket[]>(`${ITEM_SELECT} WHERE w.state = 'open' AND w.kind <> 'directory_report' AND w.escalate_at IS NOT NULL AND w.escalate_at <= ?${teamScope === "team" ? " AND w.owner_agency_id = ?" : ""} ORDER BY w.escalate_at ASC LIMIT 200`, teamScope === "team" ? [timestamp, staff.agencyId] : [timestamp]);
      // Team queue rows carry no case number: the supervisor opens the case through their own scope.
      teamQueue = rows.map((row) => present(row, false));
    }
    res.json({ items, teamQueue, timers: "Spec defaults (business time, Mon–Fri 8:00–17:00 Pacific). Agency-configurable timers are not available yet." });
  });

  // CE/HMIS closure codes, suppressed aggregate shaped for a Stanislaus CSA (CA-510) comparison (addendum M-2).
  const loadHandoffClosureReport = async (session: SessionContext, query: Record<string, unknown>) => {
    const period = parseReportPeriod(query, now());
    if (!period.ok) return period;
    // Supervisors see their own agency's handoffs; researchers and org admins see the program.
    const teamOnly = capabilityScope(session.staff?.role, "reports.aggregate") === "team";
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT state, closed_from, withdrawn_by, research_code, service_category, sent_at, accepted_at, service_started_at FROM handoffs WHERE sent_at IS NOT NULL AND sent_at >= ? AND sent_at < ?${teamOnly ? " AND from_agency_id = ?" : ""}`,
      teamOnly ? [period.startMs, period.endMs, session.staff?.agencyId ?? ""] : [period.startMs, period.endMs]
    );
    const reportRows: HandoffReportRow[] = rows.map((row) => ({
      state: (isHandoffState(row.state) ? row.state : "sent") as HandoffState,
      closedFrom: isHandoffState(row.closed_from) ? row.closed_from : null,
      withdrawnBy: row.withdrawn_by ?? null,
      researchCode: (["passive", "unverified", "warm", "closed_loop"].includes(String(row.research_code)) ? row.research_code : "unverified") as HandoffReportRow["researchCode"],
      serviceCategory: row.service_category ?? null,
      sentAt: row.sent_at === null ? null : Number(row.sent_at),
      acceptedAt: row.accepted_at === null ? null : Number(row.accepted_at),
      serviceStartedAt: row.service_started_at === null ? null : Number(row.service_started_at),
    }));
    return { ok: true as const, scope: teamOnly ? "agency" : "program", report: buildHandoffClosureReport(reportRows, { from: period.from, to: period.to }, MIN_CELL_SIZE) };
  };

  app.get("/api/research/handoff-closure", async (req, res) => {
    const session = await requireSession(req, res); if (!session) return;
    const result = await loadHandoffClosureReport(session, req.query as Record<string, unknown>);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ scope: result.scope, report: result.report, methodology: `Handoffs sent in ${result.report.period.from} to ${result.report.period.to}, counted once by the furthest CE stage reached and by final closure code. Counts from 1 to ${MIN_CELL_SIZE - 1} are suppressed with complementary suppression, and a value shown in two tables is hidden in both when either hides it. Handoff codes are provisional until the reliability gate is met. No individual-level records are returned.` });
  });

  app.get("/api/research/handoff-closure.csv", async (req, res) => {
    const session = await requireSession(req, res); if (!session) return;
    const result = await loadHandoffClosureReport(session, req.query as Record<string, unknown>);
    if (!result.ok) return res.status(400).json({ error: result.error });
    await recordExportAudit(session, "handoff-closure-ca510-csv", { identified: false, rowCount: 0, filters: { from: result.report.period.from, to: result.report.period.to, scope: result.scope } });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename=zipshift-handoff-closure-${result.report.cocCode}-${result.report.period.from}-to-${result.report.period.to}.csv`);
    res.send(handoffClosureReportToCsv(result.report));
  });

  app.post("/api/staff/navigator-events", async (req, res) => {
    const session = await requireIdentifiedStaff(req, res);
    if (!session) return;
    const body = req.body as { caseId?: unknown; eventType?: unknown; details?: unknown; note?: unknown };
    const allowed = ["NAVIGATOR_MESSAGE_SENT", "NAVIGATOR_QUIET_HOURS_UPDATED", "NAVIGATOR_FHIR_PREVIEWED"];
    if (typeof body.caseId !== "string" || !allowed.includes(String(body.eventType))) return res.status(400).json({ error: "Provide a case and supported Navigator event." });
    if (!(await requireScopedCase(session, res, body.caseId, "contact.quick_log"))) return;
    const details = body.details && typeof body.details === "object" && !Array.isArray(body.details) ? body.details : {};
    await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [randomUUID(), body.caseId, session.user.id, String(body.eventType), JSON.stringify(details), typeof body.note === "string" ? body.note.trim().slice(0, 500) || null : null, now()]);
    res.status(201).json({ success: true });
  });

  app.patch("/api/staff/cases/:caseId/housing-status", async (req, res) => {
    const session = await requireIdentifiedStaff(req, res);
    if (!session) return;
    if (!canRecordAccessOutcome(session.user)) return res.status(403).json({ error: "Only administrators and care-team staff can edit housing status." });
    const body = req.body as { housingStatus?: unknown; sdohConsent?: unknown };
    if (!(await requireScopedCase(session, res, req.params.caseId, "case.update"))) return;
    const consent = body.sdohConsent === true;
    const housingStatus = normalizeHousingStatus(body.housingStatus, consent);
    if (consent && body.housingStatus !== null && body.housingStatus !== undefined && body.housingStatus !== "" && !housingStatus) return res.status(400).json({ error: "Choose a supported housing status or prefer not to say." });
    const timestamp = now();
    // Withdrawing SDOH consent clears the stored value.
    await db.execute("UPDATE referral_cases SET housing_status = ?, housing_status_updated_at = ?, sdoh_consent = ?, updated_at = ? WHERE id = ?", [housingStatus, housingStatus ? timestamp : null, consent, timestamp, req.params.caseId]);
    await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [randomUUID(), req.params.caseId, session.user.id, "HOUSING_STATUS_UPDATED", JSON.stringify({ recorded: Boolean(housingStatus), sdohConsent: consent }), "Housing information updated.", timestamp]);
    res.json({ success: true, housingStatus, sdohConsent: consent });
  });

  app.get("/api/staff/cases/:caseId/outcomes", async (req, res) => {
    const session = await requireIdentifiedStaff(req, res);
    if (!session) return;
    if (!canRecordAccessOutcome(session.user)) return res.status(403).json({ error: "Only administrators and care-team staff can view individual referral outcomes." });
    if (!(await requireScopedCase(session, res, req.params.caseId, "case.view"))) return;
    const [rows] = await db.query<RowDataPacket[]>("SELECT id, outcome, barriers_json, connected_at, source, recorded_by_role, created_at FROM referral_access_outcomes WHERE case_id = ? ORDER BY created_at DESC, id DESC LIMIT 50", [req.params.caseId]);
    res.json({ outcomes: rows.map((row) => ({ id: row.id, outcome: row.outcome, barriers: parseJson<string[]>(row.barriers_json, []), connectedAt: row.connected_at ? Number(row.connected_at) : null, source: row.source, recordedByRole: row.recorded_by_role || null, createdAt: Number(row.created_at) })) });
  });

  app.post("/api/staff/cases/:caseId/outcomes", async (req, res) => {
    const session = await requireIdentifiedStaff(req, res);
    if (!session) return;
    if (!canRecordAccessOutcome(session.user)) return res.status(403).json({ error: "Only administrators and care-team staff can record referral outcomes." });
    const scopedCase = await requireScopedCase(session, res, req.params.caseId, "outcome.record");
    if (!scopedCase) return;
    const rows = [scopedCase];
    const validation = validateAccessOutcome(req.body, { caseCreatedAt: Number(rows[0].created_at), now: now() });
    if (!validation.ok) return res.status(400).json({ error: validation.error });
    const recorded = await recordAccessOutcome({ caseId: req.params.caseId, value: validation.value, source: "staff", actorUserId: session.user.id, actorRole: session.staff?.role || session.user.specialistRole || session.user.role, housingStatus: rows[0].sdoh_consent ? rows[0].housing_status || null : null });
    res.status(201).json({ success: true, ...recorded, ...validation.value });
  });

  app.post("/api/cases/:caseId/outcome", async (req, res) => {
    const session = await requireRole(req, res, ["client"]);
    if (!session) return;
    const [rows] = await db.query<RowDataPacket[]>("SELECT id, created_at, housing_status, sdoh_consent FROM referral_cases WHERE id = ? AND client_id = ? LIMIT 1", [req.params.caseId, session.user.id]);
    if (!rows[0]) return res.status(404).json({ error: "Referral not found." });
    const outcome = (req.body as { outcome?: unknown })?.outcome;
    if (outcome !== "connected" && outcome !== "not_connected") return res.status(400).json({ error: "Tell us whether you got the help." });
    const validation = validateAccessOutcome(req.body, { caseCreatedAt: Number(rows[0].created_at), now: now() });
    if (!validation.ok) return res.status(400).json({ error: validation.error });
    await recordAccessOutcome({ caseId: req.params.caseId, value: validation.value, source: "client", actorUserId: session.user.id, actorRole: "client", housingStatus: rows[0].sdoh_consent ? rows[0].housing_status || null : null });
    // Client self-report (spec §2): "I got the help" records contact made on the newest accepted handoff.
    // Service started and dead end stay with the receiver or the sender on confirmation.
    let handoffUpdated = false;
    if (validation.value.outcome === "connected") {
      const [accepted] = await db.query<RowDataPacket[]>(`${HANDOFF_SELECT} WHERE h.case_id = ? AND h.state = 'accepted' ORDER BY h.sequence_no DESC, h.created_at DESC LIMIT 1`, [req.params.caseId]);
      const row = accepted[0] as HandoffRow | undefined;
      if (row) {
        const result = await applyHandoffTransition({ row, input: { to: "contact_made", reason: null, confirmation: "client_report", barrier: null, occurredAt: null, idempotencyKey: null }, actorKind: "client", actorUserId: session.user.id, actorRole: "client", receivingAgency: agencyFromRow(row) });
        handoffUpdated = result.ok && !result.replayed;
      }
    }
    res.status(201).json({ success: true, handoffUpdated });
  });

  const loadAccessOutcomeReport = async (periodDays: number) => {
    const since = now() - periodDays * 24 * 60 * 60 * 1000;
    const [caseRows] = await db.query<RowDataPacket[]>("SELECT id AS case_id, created_at, housing_status, sdoh_consent FROM referral_cases WHERE created_at >= ?", [since]);
    const [ledgerRows] = await db.query<RowDataPacket[]>("SELECT o.case_id, o.outcome, o.barriers_json, o.housing_status_snapshot, o.connected_at, o.created_at FROM referral_access_outcomes o JOIN referral_cases c ON c.id = o.case_id WHERE c.created_at >= ?", [since]);
    return buildAccessOutcomeReport(toOutcomeReportRows(caseRows as unknown as CaseOutcomeSourceRow[], ledgerRows as unknown as OutcomeLedgerSourceRow[]), MIN_CELL_SIZE);
  };
  const reportPeriod = (value: unknown) => { const days = Number(value); return [90, 180, 365, 730].includes(days) ? days : 365; };

  app.get("/api/research/access-outcomes", async (req, res) => {
    const session = await requireRole(req, res, ["admin", "researcher"]);
    if (!session) return;
    const periodDays = reportPeriod(req.query.periodDays);
    res.json({ periodDays, report: await loadAccessOutcomeReport(periodDays), methodology: `Referrals created in the last ${periodDays} days, grouped by consented housing status (HUD-aligned). Each referral counts once using its latest recorded outcome. Counts from 1 to ${MIN_CELL_SIZE - 1} are suppressed, with complementary suppression; rates and medians are hidden when any contributing count is suppressed. No individual-level records are returned.` });
  });

  app.get("/api/research/access-outcomes.csv", async (req, res) => {
    const session = await requireRole(req, res, ["admin", "researcher"]);
    if (!session) return;
    const periodDays = reportPeriod(req.query.periodDays);
    const csv = accessOutcomeReportToCsv(await loadAccessOutcomeReport(periodDays));
    await db.execute("INSERT INTO generated_reports (id, requested_by, report_type, filters_json, created_at) VALUES (?, ?, ?, ?, ?)", [randomUUID(), session.user.id, "access-outcomes-aggregate", JSON.stringify({ periodDays, minimumCellSize: MIN_CELL_SIZE }), now()]);
    await recordExportAudit(session, "access-outcomes-aggregate-csv", { identified: false, filters: { periodDays, minimumCellSize: MIN_CELL_SIZE } });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename=zipshift-access-outcomes-aggregate-${periodDays}d.csv`);
    res.send(csv);
  });

  app.get("/api/staff/yellowbook/cases/:caseId", async (req, res) => {
    const session = await requireIdentifiedStaff(req, res);
    if (!session) return;
    if (!(await requireScopedCase(session, res, req.params.caseId, "case.view"))) return;
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT y.*, c.case_number
       FROM yellowbook_encounters y
       LEFT JOIN referral_cases c ON c.id = y.case_id
       WHERE y.case_id = ? ORDER BY y.updated_at DESC LIMIT 1`,
      [req.params.caseId]
    );
    res.json({ encounter: rows[0] ? normalizeYellowBook(rows[0]) : null });
  });

  app.post("/api/staff/yellowbook", async (req, res) => {
    const session = await requireIdentifiedStaff(req, res);
    if (!session) return;
    const body = req.body as Record<string, any>;
    if (!body.caseId || !body.patientName) return res.status(400).json({ error: "A case and patient name are required." });
    if (!(await requireScopedCase(session, res, String(body.caseId), "case.update", "The linked case could not be found."))) return;
    const id = randomUUID();
    const timestamp = now();
    await db.execute(
      `INSERT INTO yellowbook_encounters
       (id, case_id, patient_name, chief_complaint, narrative, encounter_status, privacy_mode, encounter_json, plan_json, pause_report_json, created_by, updated_by_role, created_at, updated_at, paused_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, body.caseId, String(body.patientName), String(body.chiefComplaint || ""), String(body.narrative || ""), body.encounterStatus || "active", Boolean(body.privacyMode), JSON.stringify(body.encounter || {}), JSON.stringify(body.plan || {}), null, session.user.id, session.user.role, timestamp, timestamp, null]
    );
    await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [randomUUID(), body.caseId, session.user.id, "YELLOWBOOK_ENCOUNTER_CREATED", JSON.stringify({ encounterId: id }), "YellowBook encounter opened.", timestamp]);
    const [rows] = await db.query<RowDataPacket[]>("SELECT y.*, c.case_number FROM yellowbook_encounters y LEFT JOIN referral_cases c ON c.id = y.case_id WHERE y.id = ?", [id]);
    res.status(201).json({ encounter: normalizeYellowBook(rows[0]) });
  });

  app.get("/api/staff/yellowbook/:encounterId/events", async (req, res) => {
    const session = await requireIdentifiedStaff(req, res);
    if (!session) return;
    const [encounterRows] = await db.query<RowDataPacket[]>("SELECT case_id, privacy_mode FROM yellowbook_encounters WHERE id = ? LIMIT 1", [req.params.encounterId]);
    if (!encounterRows[0]) return res.status(404).json({ error: "The YellowBook encounter could not be found." });
    if (!(await requireScopedCase(session, res, String(encounterRows[0].case_id), "case.view", "The YellowBook encounter could not be found."))) return;
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT e.event_type, e.note, e.created_at, actor.role AS actor_role
       FROM case_events e
       LEFT JOIN app_users actor ON actor.id = e.actor_user_id
       WHERE e.case_id = ? AND JSON_UNQUOTE(JSON_EXTRACT(e.event_data_json, '$.encounterId')) = ?
       ORDER BY e.created_at DESC LIMIT 8`,
      [encounterRows[0].case_id, req.params.encounterId]
    );
    const privacyMode = Boolean(encounterRows[0].privacy_mode);
    res.json({ events: rows.map((row) => ({ eventType: row.event_type, note: privacyMode ? null : row.note || null, createdAt: Number(row.created_at), actorRole: privacyMode ? null : row.actor_role || null })) });
  });
  app.get("/api/staff/yellowbook/:encounterId/export.pdf", async (req, res) => {
    const session = await requireIdentifiedStaff(req, res);
    if (!session) return;
    if (!(await requireScopedChild(session, res, "yellowbook_encounters", req.params.encounterId, "case.view", "The YellowBook encounter could not be found."))) return;
    const [rows] = await db.query<RowDataPacket[]>("SELECT y.*, c.case_number FROM yellowbook_encounters y LEFT JOIN referral_cases c ON c.id = y.case_id WHERE y.id = ? LIMIT 1", [req.params.encounterId]);
    if (!rows[0]) return res.status(404).json({ error: "The YellowBook encounter could not be found." });
    const encounter = normalizeYellowBook(rows[0]);
    const pdf = buildYellowBookPdf({
      caseNumber: encounter.caseNumber,
      patientName: encounter.patientName,
      privacyMode: encounter.privacyMode,
      encounterStatus: encounter.encounterStatus,
      updatedAt: encounter.updatedAt,
      chiefComplaint: encounter.chiefComplaint,
      narrative: encounter.narrative,
      encounterResponse: encounter.encounter.response,
      plan: { immediate: encounter.plan.immediate || "", followUp: encounter.plan.followUp || "", referral: encounter.plan.referral || "" },
    });
    const bytes = pdf.output("arraybuffer");
    await recordExportAudit(session, "yellowbook-encounter-pdf", { identified: true, rowCount: 1, targetId: req.params.encounterId });
    res.status(200).set({ "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="zipshift-yellowbook-${encounter.caseNumber}.pdf"` }).send(Buffer.from(bytes));
  });

  app.patch("/api/staff/yellowbook/:encounterId", async (req, res) => {
    const session = await requireIdentifiedStaff(req, res);
    if (!session) return;
    const body = req.body as Record<string, any>;
    if (!(await requireScopedChild(session, res, "yellowbook_encounters", req.params.encounterId, "case.update", "The YellowBook encounter could not be found."))) return;
    const statuses = ["active", "paused", "discontinued", "completed"];
    if (body.encounterStatus && !statuses.includes(body.encounterStatus)) return res.status(400).json({ error: "Use a valid encounter status." });
    const timestamp = now();
    const nextStatus = body.encounterStatus || "active";
    const updates = ["patient_name = ?", "chief_complaint = ?", "narrative = ?", "encounter_status = ?", "privacy_mode = ?", "encounter_json = ?", "plan_json = ?", "pause_report_json = ?", "updated_by_role = ?", "updated_at = ?", "paused_at = ?"];
    const values: Array<string | number | boolean | null> = [String(body.patientName || "Client record"), String(body.chiefComplaint || ""), String(body.narrative || ""), nextStatus, Boolean(body.privacyMode), JSON.stringify(body.encounter || {}), JSON.stringify(body.plan || {}), nextStatus === "paused" ? JSON.stringify({ savedAt: timestamp, narrative: body.narrative || "", plan: body.plan || {} }) : null, session.user.role, timestamp, nextStatus === "paused" ? timestamp : null, req.params.encounterId];
    const [result] = await db.execute(`UPDATE yellowbook_encounters SET ${updates.join(", ")} WHERE id = ?`, values);
    if (!(result as any).affectedRows) return res.status(404).json({ error: "The YellowBook encounter could not be found." });
    await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) SELECT ?, case_id, ?, ?, ?, ?, ? FROM yellowbook_encounters WHERE id = ?", [randomUUID(), session.user.id, "YELLOWBOOK_ENCOUNTER_SAVED", JSON.stringify({ encounterId: req.params.encounterId, status: nextStatus }), nextStatus === "paused" ? "YellowBook encounter paused with a safe-to-resume report." : "YellowBook encounter saved.", timestamp, req.params.encounterId]);
    const [rows] = await db.query<RowDataPacket[]>("SELECT y.*, c.case_number FROM yellowbook_encounters y LEFT JOIN referral_cases c ON c.id = y.case_id WHERE y.id = ?", [req.params.encounterId]);
    res.json({ encounter: normalizeYellowBook(rows[0]) });
  });

  app.get("/api/staff/reports/summary", async (req, res) => {
    const session = await requireRole(req, res, ["admin", "researcher"]);
    if (!session) return;
    const [caseRows] = await db.query<RowDataPacket[]>("SELECT status, COUNT(*) AS count FROM referral_cases GROUP BY status");
    const [directoryRows] = await db.query<RowDataPacket[]>("SELECT COUNT(*) AS total, SUM(verified = TRUE) AS verified FROM directory_resources");
    const [eventRows] = await db.query<RowDataPacket[]>("SELECT event_type, COUNT(*) AS count FROM case_events GROUP BY event_type ORDER BY count DESC LIMIT 8");
    // Counts of 1–10 (and the values they could be derived from) are suppressed by the shared helper (spec §6).
    res.json(buildSummaryReport({
      caseStatusCounts: caseRows.map((row) => ({ status: String(row.status), count: Number(row.count) })),
      directory: { total: Number(directoryRows[0]?.total || 0), verified: Number(directoryRows[0]?.verified || 0) },
      eventCounts: eventRows.map((row) => ({ eventType: String(row.event_type), count: Number(row.count) })),
    }));
  });

  /** Loads an export approval and, when it is valid for this person and export, marks it used (single-use). */
  const consumeExportApproval = async (session: SessionContext, approvalId: unknown, exportType: ExportType, scopeId: string): Promise<{ ok: true; row: ExportApprovalRow } | { ok: false; status: number; error: string }> => {
    const id = typeof approvalId === "string" && /^[A-Za-z0-9-]{1,64}$/.test(approvalId) ? approvalId : null;
    const [rows] = id ? await db.query<RowDataPacket[]>("SELECT id, export_type, scope_type, scope_id, status, requested_by, requested_at, decided_by, decided_at, used_at FROM export_approvals WHERE id = ? LIMIT 1", [id]) : [[] as RowDataPacket[]];
    const row = (rows[0] as unknown as ExportApprovalRow | undefined) ?? null;
    const decision = checkExportApproval(row, { requesterId: session.user.id, exportType, scopeId, nowMs: now() });
    if (!decision.ok || !row) return { ok: false, status: decision.ok ? 403 : decision.status, error: decision.ok ? "This export needs a second approver." : decision.error };
    const [result] = await db.execute("UPDATE export_approvals SET used_at = ? WHERE id = ? AND status = 'approved' AND used_at IS NULL", [now(), row.id]);
    if (!(result as { affectedRows?: number }).affectedRows) return { ok: false, status: 403, error: "This approval was already used. Request the export again." };
    return { ok: true, row };
  };

  // Second-approver export requests (spec §6). Requests and decisions are also written to access_audit.
  app.post("/api/exports/requests", async (req, res) => {
    const session = await requireRole(req, res, ["admin", "researcher"]);
    if (!session) return;
    const parsed = parseExportRequest(req.body);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    const { exportType, scopeType, scopeId, reason } = parsed.value;
    if (exportType === "case-report-csv" && !canAccessIdentifiedData(session.user)) return res.status(403).json({ error: RESEARCHER_FORBIDDEN_MESSAGE });
    // Role check per export: identified case CSV for supervisors (own agency) and org admins; study CSV for researchers and org admins.
    if (exportType === "case-report-csv" && (!can(session.staff?.role, "case.export") || (capabilityScope(session.staff?.role, "case.export") === "team" && scopeId !== session.staff?.agencyId))) return res.status(403).json({ error: "Your role cannot request this export for that agency.", code: "capability_required" });
    if (exportType === "research-study-csv" && !can(session.staff?.role, "research.export")) return res.status(403).json({ error: "Your role cannot request a study export.", code: "capability_required" });
    if (exportType === "research-study-csv" && !(await hasStudyAccess(session, scopeId))) return res.status(403).json({ error: "You are not assigned to this study." });
    if (exportType === "pathway-audit-csv" && (!can(session.staff?.role, "research.export") || !(await hasStudyAccess(session, scopeId)))) return res.status(403).json({ error: "Only study members with export rights can request the pathway-audit CSV.", code: "capability_required" });
    const id = randomUUID();
    const requestedAt = now();
    await db.execute(
      "INSERT INTO export_approvals (id, export_type, scope_type, scope_id, reason, status, requested_by, requested_role, requested_at, build_id) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)",
      [id, exportType, scopeType, scopeId, reason, session.user.id, accessTier(session.user), requestedAt, currentBuildId()]
    );
    res.status(201).json({ request: { id, exportType, scopeType, scopeId, reason, status: "pending", mine: true, requestedAt, decidedAt: null }, label: EXPORT_TYPES[exportType].label });
  });

  app.get("/api/exports/requests", async (req, res) => {
    const session = await requireRole(req, res, ["admin", "researcher"]);
    if (!session) return;
    const isAdmin = session.user.role === "admin";
    const [rows] = await db.query<RowDataPacket[]>(
      isAdmin
        ? "SELECT id, export_type, scope_type, scope_id, reason, status, requested_by, requested_at, decided_by, decided_at, used_at FROM export_approvals WHERE requested_by = ? OR status = 'pending' ORDER BY requested_at DESC LIMIT 100"
        : "SELECT id, export_type, scope_type, scope_id, reason, status, requested_by, requested_at, decided_by, decided_at, used_at FROM export_approvals WHERE requested_by = ? ORDER BY requested_at DESC LIMIT 100",
      [session.user.id]
    );
    // Agencies arrive with the roles and agencies work; until that table exists the list is empty.
    let agencies: Array<{ id: string; name: string }> = [];
    try {
      const [agencyRows] = await db.query<RowDataPacket[]>("SELECT id, name FROM agencies WHERE is_active = TRUE ORDER BY name LIMIT 200");
      agencies = agencyRows.map((row) => ({ id: String(row.id), name: String(row.name) }));
    } catch {
      agencies = [];
    }
    const nowMs = now();
    res.json({ requests: rows.map((row) => presentExportRequest(row as unknown as ExportApprovalRow & { reason: string }, session.user.id, nowMs)), canApprove: isAdmin, agencies });
  });

  const decideExportRequest = (decision: "approved" | "denied") => async (req: Request, res: Response) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    const [rows] = await db.query<RowDataPacket[]>("SELECT id, export_type, scope_type, scope_id, status, requested_by, requested_at, decided_by, decided_at, used_at FROM export_approvals WHERE id = ? LIMIT 1", [req.params.requestId]);
    const row = rows[0] as unknown as ExportApprovalRow | undefined;
    if (!row) return res.status(404).json({ error: "Export request not found." });
    const allowed = canDecideExportRequest(session.user, row, now());
    if (!allowed.ok) return res.status(allowed.status).json({ error: allowed.error });
    const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 500) : "";
    if (note && containsLikelyIdentifier(note)) return res.status(400).json({ error: "Leave identifiers out of the note." });
    const decidedAt = now();
    const [result] = await db.execute("UPDATE export_approvals SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ? AND status = 'pending' AND requested_by <> ?", [decision, session.user.id, decidedAt, note || null, row.id, session.user.id]);
    if (!(result as { affectedRows?: number }).affectedRows) return res.status(409).json({ error: "This export request was already decided." });
    res.json({ request: presentExportRequest({ ...row, status: decision, decided_by: session.user.id, decided_at: decidedAt }, session.user.id, decidedAt) });
  };
  app.post("/api/admin/export-requests/:requestId/approve", decideExportRequest("approved"));
  app.post("/api/admin/export-requests/:requestId/deny", decideExportRequest("denied"));

  app.get("/api/staff/reports/export", async (req, res) => {
    const session = await requireIdentifiedStaff(req, res);
    if (!session) return;
    // Identified export: one agency's cases, only with a second person's approval (spec §6).
    // Supervisors may export only their own agency; org admins any agency (approval required).
    const agencyId = typeof req.query.agencyId === "string" ? req.query.agencyId : "";
    if (capabilityScope(session.staff?.role, "case.export") === "team" && agencyId !== session.staff?.agencyId) return res.status(403).json({ error: "Supervisors can export only their own agency's cases.", code: "agency_scope" });
    const approval = await consumeExportApproval(session, req.query.approval, "case-report-csv", agencyId);
    if (!approval.ok) return res.status(approval.status).json({ error: approval.error, code: "export_approval_required" });
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT c.case_number, c.service_category, c.status, c.priority, c.created_at, c.updated_at,
              client.display_name AS client_name, assignee.display_name AS assigned_name
       FROM referral_cases c
       LEFT JOIN app_users client ON client.id = c.client_id
       LEFT JOIN app_users assignee ON assignee.id = c.assigned_to
       WHERE c.agency_id = ?
       ORDER BY c.created_at DESC`,
      [approval.row.scope_id]
    );
    const csv = createCaseCsv(rows.map((row) => ({ caseNumber: row.case_number, clientName: row.client_name, serviceCategory: row.service_category, status: row.status, priority: row.priority, assignedName: row.assigned_name, createdAt: new Date(Number(row.created_at)).toISOString(), updatedAt: new Date(Number(row.updated_at)).toISOString() })));
    await db.execute("INSERT INTO generated_reports (id, requested_by, report_type, filters_json, created_at) VALUES (?, ?, ?, ?, ?)", [randomUUID(), session.user.id, "case-export", JSON.stringify({ agencyId: approval.row.scope_id, approvalId: approval.row.id }), now()]);
    await recordExportAudit(session, "case-report-csv", { identified: true, rowCount: rows.length, filters: { agencyId: approval.row.scope_id, approvalId: approval.row.id, approvedBy: approval.row.decided_by } });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", "attachment; filename=zipshift-case-report.csv");
    res.send(csv);
  });
  app.get("/api/intake-library", async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return;
    const [rows] = await db.query<RowDataPacket[]>("SELECT * FROM intake_packet_forms WHERE active = TRUE ORDER BY category, title");
    res.json({ forms: rows.map((row) => ({ id: row.id, slug: row.slug, title: row.title, category: row.category, description: row.description, requiredRole: row.required_role, clinical: isClinicalTeam(row.required_role), allowed: teamFormAllowed(session, row.required_role), sourceFileName: row.source_file_name, storageUrl: row.storage_url, pageCount: Number(row.page_count), officialNotice: row.official_notice })) });
  });
  app.post("/api/intake-library/assemble", async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return;
    const body = req.body as { caseId?: unknown; title?: unknown; formIds?: unknown };
    if (typeof body.caseId !== "string" || typeof body.title !== "string" || body.title.trim().length < 3 || !Array.isArray(body.formIds) || body.formIds.length < 1 || body.formIds.length > 20 || body.formIds.some((id) => typeof id !== "string")) return res.status(400).json({ error: "Choose a case, packet title, and one to twenty intake forms." });
    const scopedCase = await requireScopedCase(session, res, body.caseId, "case.update", "Active client case not found.");
    if (!scopedCase) return;
    if (!["new", "in_progress", "pending"].includes(String(scopedCase.status))) return res.status(404).json({ error: "Active client case not found." });
    const formIds = body.formIds as string[]; const [forms] = await db.query<RowDataPacket[]>(`SELECT id, required_role FROM intake_packet_forms WHERE active = TRUE AND id IN (${formIds.map(() => "?").join(",")})`, formIds);
    if (forms.length !== formIds.length) return res.status(400).json({ error: "One or more selected forms are unavailable." });
    if (forms.some((form) => !clinicalFormAllowed(session, form.required_role))) return res.status(403).json({ error: CLINICAL_FORM_FORBIDDEN, code: "clinical_forms_restricted" });
    const packetId = randomUUID(); const timestamp = now(); await db.execute("INSERT INTO intake_packets (id, case_id, title, status, created_by, created_at, updated_at) VALUES (?, ?, ?, 'assembled', ?, ?, ?)", [packetId, body.caseId, body.title.trim(), session.user.id, timestamp, timestamp]);
    for (let index = 0; index < formIds.length; index += 1) await db.execute("INSERT INTO intake_packet_items (id, packet_id, packet_form_id, sort_order) VALUES (?, ?, ?, ?)", [randomUUID(), packetId, formIds[index], index]);
    await db.execute("INSERT INTO case_document_audit_events (id, case_id, packet_id, actor_user_id, action, details_json, created_at) VALUES (?, ?, ?, ?, 'PACKET_ASSEMBLED', ?, ?)", [randomUUID(), body.caseId, packetId, session.user.id, JSON.stringify({ title: body.title.trim(), formIds }), timestamp]); res.status(201).json({ packetId });
  });
  app.get("/api/care-portal/cases/:caseId/documents", async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return;
    if (!(await requireScopedCase(session, res, req.params.caseId, "case.view"))) return;
    const [files] = await db.query<RowDataPacket[]>(`SELECT f.*, p.title AS packet_form_title, (SELECT s.signed_at FROM case_document_file_signatures s WHERE s.file_id = f.id ORDER BY s.signed_at DESC LIMIT 1) AS signed_at FROM case_document_files f LEFT JOIN intake_packet_forms p ON p.id = f.packet_form_id WHERE f.case_id = ? ORDER BY f.uploaded_at DESC`, [req.params.caseId]);
    const [audit] = await db.query<RowDataPacket[]>(`SELECT a.*, u.display_name AS actor_name FROM case_document_audit_events a JOIN app_users u ON u.id = a.actor_user_id WHERE a.case_id = ? ORDER BY a.created_at DESC LIMIT 100`, [req.params.caseId]);
    res.json({ files: files.map((row) => ({ id: row.id, originalFilename: row.original_filename, packetFormTitle: row.packet_form_title || null, mimeType: row.mime_type, byteSize: Number(row.byte_size), sha256: row.sha256, status: row.status, signedAt: row.signed_at ? Number(row.signed_at) : null, uploadedAt: Number(row.uploaded_at) })), audit: audit.map((row) => ({ id: row.id, fileId: row.file_id || null, packetId: row.packet_id || null, action: row.action, details: parseJson(row.details_json, {}), actorName: row.actor_name, createdAt: Number(row.created_at) })) });
  });
  app.post("/api/care-portal/cases/:caseId/files", express.raw({ type: ["application/pdf", "application/octet-stream"], limit: "20mb" }), async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return;
    const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0); const name = typeof req.headers["x-file-name"] === "string" ? req.headers["x-file-name"].slice(0, 255) : "uploaded-intake.pdf"; const packetFormId = typeof req.headers["x-packet-form-id"] === "string" ? req.headers["x-packet-form-id"] : null;
    if (buffer.length < 5 || buffer.subarray(0, 4).toString() !== "%PDF") return res.status(400).json({ error: "Only valid PDF files can be uploaded." });
    const scopedCase = await requireScopedCase(session, res, req.params.caseId, "case.update", "Active client case not found."); if (!scopedCase) return;
    if (!["new", "in_progress", "pending"].includes(String(scopedCase.status))) return res.status(404).json({ error: "Active client case not found." });
    if (packetFormId) { const [forms] = await db.query<RowDataPacket[]>("SELECT id, required_role FROM intake_packet_forms WHERE id = ? AND active = TRUE LIMIT 1", [packetFormId]); if (!forms[0]) return res.status(400).json({ error: "Selected packet form is unavailable." }); if (!clinicalFormAllowed(session, forms[0].required_role)) return res.status(403).json({ error: CLINICAL_FORM_FORBIDDEN, code: "clinical_forms_restricted" }); }
    const sha256 = createHash("sha256").update(buffer).digest("hex"); const stored = await storagePut(`case-documents/${req.params.caseId}/${name.replace(/[^a-zA-Z0-9._-]/g, "_")}`, buffer, "application/pdf"); const fileId = randomUUID(); const timestamp = now();
    await db.execute("INSERT INTO case_document_files (id, case_id, packet_form_id, original_filename, storage_key, storage_url, mime_type, byte_size, sha256, uploaded_by, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, 'application/pdf', ?, ?, ?, ?)", [fileId, req.params.caseId, packetFormId, name, stored.key, stored.url, buffer.length, sha256, session.user.id, timestamp]); await db.execute("INSERT INTO case_document_audit_events (id, case_id, file_id, actor_user_id, action, details_json, created_at) VALUES (?, ?, ?, ?, 'PDF_UPLOADED', ?, ?)", [randomUUID(), req.params.caseId, fileId, session.user.id, JSON.stringify({ originalFilename: name, byteSize: buffer.length, sha256, packetFormId }), timestamp]); res.status(201).json({ id: fileId, sha256 });
  });
  app.get("/api/care-portal/files/:fileId/download", async (req, res) => { const session = await requireCareTeam(req, res); if (!session) return; const [rows] = await db.query<RowDataPacket[]>("SELECT f.storage_key, f.case_id, p.required_role FROM case_document_files f LEFT JOIN intake_packet_forms p ON p.id = f.packet_form_id WHERE f.id = ? LIMIT 1", [req.params.fileId]); if (!rows[0]) return res.status(404).json({ error: "Document not found." }); if (!(await requireScopedCase(session, res, String(rows[0].case_id), "case.view", "Document not found."))) return; if (!clinicalFormAllowed(session, rows[0].required_role)) return res.status(403).json({ error: CLINICAL_FORM_FORBIDDEN, code: "clinical_forms_restricted" }); await recordExportAudit(session, "case-document-pdf-download", { identified: true, rowCount: 1, targetId: req.params.fileId }); res.redirect(await storageGetSignedUrl(rows[0].storage_key)); });
  app.patch("/api/care-portal/files/:fileId/status", async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return;
    const nextStatus = req.body?.status;
    if (!['review', 'void'].includes(nextStatus)) return res.status(400).json({ error: "Choose review or void." });
    const [rows] = await db.query<RowDataPacket[]>("SELECT f.case_id, f.status, p.required_role FROM case_document_files f LEFT JOIN intake_packet_forms p ON p.id = f.packet_form_id WHERE f.id = ? LIMIT 1", [req.params.fileId]);
    if (!rows[0]) return res.status(404).json({ error: "Document not found." });
    if (!(await requireScopedCase(session, res, String(rows[0].case_id), "case.update", "Document not found."))) return;
    if (!clinicalFormAllowed(session, rows[0].required_role)) return res.status(403).json({ error: CLINICAL_FORM_FORBIDDEN, code: "clinical_forms_restricted" });
    if (!teamFormAllowed(session, rows[0].required_role)) return res.status(403).json({ error: "This document is restricted to its assigned specialist role." });
    if (rows[0].status === 'signed' || rows[0].status === 'void') return res.status(409).json({ error: "Signed or void documents cannot change status." });
    if (nextStatus === 'review' && rows[0].status !== 'uploaded') return res.status(409).json({ error: "Only uploaded documents can enter privacy review." });
    const timestamp = now(); await db.execute("UPDATE case_document_files SET status = ? WHERE id = ?", [nextStatus, req.params.fileId]); await db.execute("INSERT INTO case_document_audit_events (id, case_id, file_id, actor_user_id, action, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [randomUUID(), rows[0].case_id, req.params.fileId, session.user.id, nextStatus === 'review' ? 'PDF_PRIVACY_REVIEW_STARTED' : 'PDF_VOIDED', JSON.stringify({ previousStatus: rows[0].status, nextStatus }), timestamp]); res.json({ success: true, status: nextStatus });
  });
  app.post("/api/care-portal/files/:fileId/signatures", async (req, res) => {
    const session = await requireCareTeam(req, res);
    if (!session) return;
    const body = req.body as { signerName?: unknown; signerRole?: unknown; acknowledgement?: unknown; signatureDataUrl?: unknown };
    if (typeof body.signerName !== "string" || body.signerName.trim().length < 2 || typeof body.signerRole !== "string" || body.signerRole.trim().length < 2 || typeof body.acknowledgement !== "string" || body.acknowledgement.trim().length < 20 || typeof body.signatureDataUrl !== "string") return res.status(400).json({ error: "Enter signer name, role, acknowledgement, and draw a signature." });
    const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(body.signatureDataUrl);
    if (!match || body.signatureDataUrl.length > 2_000_000) return res.status(400).json({ error: "The signature drawing must be a valid PNG under 1.5 MB." });
    const signatureBuffer = Buffer.from(match[1], "base64");
    if (signatureBuffer.length < 100 || signatureBuffer.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return res.status(400).json({ error: "The signature drawing is invalid." });
    const [files] = await db.query<RowDataPacket[]>("SELECT f.case_id, f.status, p.required_role FROM case_document_files f LEFT JOIN intake_packet_forms p ON p.id = f.packet_form_id WHERE f.id = ? LIMIT 1", [req.params.fileId]);
    if (!files[0]) return res.status(404).json({ error: "Document not found." });
    if (!(await requireScopedCase(session, res, String(files[0].case_id), "case.update", "Document not found."))) return;
    if (!clinicalFormAllowed(session, files[0].required_role)) return res.status(403).json({ error: CLINICAL_FORM_FORBIDDEN, code: "clinical_forms_restricted" });
    if (!teamFormAllowed(session, files[0].required_role)) return res.status(403).json({ error: "This document is restricted to its assigned specialist role." });
    if (files[0].status === "signed") return res.status(409).json({ error: "This PDF already has a signature record." });
    if (files[0].status !== "review") return res.status(409).json({ error: "Complete privacy review before signing this PDF." });
    const signatureSha256 = createHash("sha256").update(signatureBuffer).digest("hex");
    const storedSignature = await storagePut(`case-signatures/${req.params.fileId}/signature.png`, signatureBuffer, "image/png");
    const timestamp = now();
    await db.execute("INSERT INTO case_document_file_signatures (id, file_id, signer_user_id, signer_name, signer_role, acknowledgement, signature_method, signature_storage_key, signature_storage_url, signature_sha256, signed_at) VALUES (?, ?, ?, ?, ?, ?, 'canvas_and_typed_acknowledgement', ?, ?, ?, ?)", [randomUUID(), req.params.fileId, session.user.id, body.signerName.trim(), body.signerRole.trim().slice(0, 60), body.acknowledgement.trim().slice(0, 4000), storedSignature.key, storedSignature.url, signatureSha256, timestamp]);
    await db.execute("UPDATE case_document_files SET status = 'signed' WHERE id = ?", [req.params.fileId]);
    await db.execute("INSERT INTO case_document_audit_events (id, case_id, file_id, actor_user_id, action, details_json, created_at) VALUES (?, ?, ?, ?, 'PDF_SIGNED_WITH_CANVAS', ?, ?)", [randomUUID(), files[0].case_id, req.params.fileId, session.user.id, JSON.stringify({ signerName: body.signerName.trim(), signerRole: body.signerRole.trim(), signatureSha256, signatureMethod: "canvas_and_typed_acknowledgement" }), timestamp]);
    res.status(201).json({ success: true, signatureSha256 });
  });
  app.get("/api/care-portal/milestones", async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return;
    const team = resolveCareTeam(session, req.query.team);
    const caseId = typeof req.query.caseId === "string" ? req.query.caseId : null;
    const scope = scopeFor(session, "case.view");
    const [rows] = await db.query<RowDataPacket[]>(`SELECT m.*, c.case_number, c.service_category, creator.display_name AS created_by_name, updater.display_name AS updated_by_name
      FROM case_milestones m JOIN referral_cases c ON c.id = m.case_id LEFT JOIN app_users creator ON creator.id = m.created_by LEFT JOIN app_users updater ON updater.id = m.updated_by
      WHERE (? = 'care_coordinator' OR m.assigned_team = ?) AND (? IS NULL OR m.case_id = ?) AND ${scope.sql} ORDER BY m.updated_at DESC LIMIT 300`, [team, team, caseId, caseId, ...scope.params]);
    res.json({ team, milestones: rows.map((row) => ({ id: row.id, caseId: row.case_id, caseNumber: row.case_number, serviceCategory: row.service_category, milestoneType: row.milestone_type, status: row.status, assignedTeam: row.assigned_team, title: row.title, summary: row.summary || "", metadata: parseJson<Record<string, unknown>>(row.metadata_json, {}), createdBy: row.created_by, createdByName: row.created_by_name || null, updatedBy: row.updated_by, updatedByName: row.updated_by_name || null, createdAt: Number(row.created_at), updatedAt: Number(row.updated_at), completedBy: row.completed_by || null, completedAt: row.completed_at ? Number(row.completed_at) : null })) });
  });
  app.post("/api/care-portal/cases/:caseId/milestones", async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return;
    const body = req.body as { milestoneType?: unknown; assignedTeam?: unknown; title?: unknown; summary?: unknown; metadata?: unknown };
    if (!isSpecialistRole(body.assignedTeam) || !LONGITUDINAL_MILESTONE_TYPES.includes(body.milestoneType as LongitudinalMilestoneType) || typeof body.title !== "string" || body.title.trim().length < 3 || body.title.trim().length > 180 || (body.summary !== undefined && typeof body.summary !== "string") || (body.metadata !== undefined && (typeof body.metadata !== "object" || body.metadata === null || Array.isArray(body.metadata)))) return res.status(400).json({ error: "Provide a valid milestone type, assigned team, title, summary, and metadata." });
    const assignedTeam = body.assignedTeam as SpecialistRole;
    if (!hasMilestonePermission(session, assignedTeam, "write")) return res.status(403).json({ error: "You may only create milestones for your assigned care team." });
    if (!(await requireScopedCase(session, res, req.params.caseId, "case.update", "Care coordination case not found."))) return;
    const id = randomUUID(); const timestamp = now(); const milestoneType = body.milestoneType as LongitudinalMilestoneType; const summary = typeof body.summary === "string" ? body.summary.trim().slice(0, 4000) : null; const metadata = JSON.stringify(body.metadata || {});
    await db.execute("INSERT INTO case_milestones (id, case_id, milestone_type, status, assigned_team, title, summary, metadata_json, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?)", [id, req.params.caseId, milestoneType, assignedTeam, body.title.trim(), summary, metadata, session.user.id, timestamp, session.user.id, timestamp]);
    const details = { milestoneId: id, milestoneType, assignedTeam, title: body.title.trim() };
    await db.execute("INSERT INTO case_milestone_audit_events (id, milestone_id, case_id, actor_user_id, actor_role, action, previous_status, next_status, details_json, created_at) VALUES (?, ?, ?, ?, ?, 'MILESTONE_CREATED', NULL, 'open', ?, ?)", [randomUUID(), id, req.params.caseId, session.user.id, session.user.specialistRole || session.user.role, JSON.stringify(details), timestamp]);
    await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, 'LONGITUDINAL_MILESTONE_CREATED', ?, ?, ?)", [randomUUID(), req.params.caseId, session.user.id, JSON.stringify(details), `Milestone created for ${assignedTeam}.`, timestamp]);
    await db.execute("UPDATE referral_cases SET updated_at = ? WHERE id = ?", [timestamp, req.params.caseId]); res.status(201).json({ id, status: "open" });
  });
  app.patch("/api/care-portal/milestones/:milestoneId", async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return;
    const body = req.body as { status?: unknown; title?: unknown; summary?: unknown; metadata?: unknown };
    const [rows] = await db.query<RowDataPacket[]>("SELECT id, case_id, assigned_team, status, title, summary, metadata_json FROM case_milestones WHERE id = ? LIMIT 1", [req.params.milestoneId]); if (!rows[0]) return res.status(404).json({ error: "Milestone not found." });
    if (!(await requireScopedCase(session, res, String(rows[0].case_id), "case.update", "Milestone not found."))) return;
    const assignedTeam = rows[0].assigned_team as SpecialistRole; const nextStatus = body.status === undefined ? String(rows[0].status) : String(body.status);
    if (!MILESTONE_STATUSES.includes(nextStatus as MilestoneStatus)) return res.status(400).json({ error: "Unsupported milestone status." });
    const action = nextStatus === "completed" ? "complete" : nextStatus === "cancelled" ? "cancel" : "write";
    if (!hasMilestonePermission(session, assignedTeam, action)) return res.status(403).json({ error: "You do not have permission to update this team milestone." });
    if (["completed", "cancelled"].includes(String(rows[0].status))) return res.status(409).json({ error: "Completed or cancelled milestones are immutable." });
    if (body.title !== undefined && (typeof body.title !== "string" || body.title.trim().length < 3 || body.title.trim().length > 180)) return res.status(400).json({ error: "Milestone title must be between 3 and 180 characters." });
    if (body.summary !== undefined && typeof body.summary !== "string") return res.status(400).json({ error: "Milestone summary must be text." });
    if (body.metadata !== undefined && (typeof body.metadata !== "object" || body.metadata === null || Array.isArray(body.metadata))) return res.status(400).json({ error: "Milestone metadata must be an object." });
    const timestamp = now(); const completed = nextStatus === "completed"; const title = typeof body.title === "string" ? body.title.trim() : rows[0].title; const summary = typeof body.summary === "string" ? body.summary.trim().slice(0, 4000) : rows[0].summary || null; const metadata = body.metadata === undefined ? rows[0].metadata_json || "{}" : JSON.stringify(body.metadata);
    await db.execute("UPDATE case_milestones SET status = ?, title = ?, summary = ?, metadata_json = ?, updated_by = ?, updated_at = ?, completed_by = ?, completed_at = ? WHERE id = ?", [nextStatus, title, summary, metadata, session.user.id, timestamp, completed ? session.user.id : null, completed ? timestamp : null, req.params.milestoneId]);
    const details = { milestoneId: req.params.milestoneId, title, assignedTeam, metadataChanged: body.metadata !== undefined };
    await db.execute("INSERT INTO case_milestone_audit_events (id, milestone_id, case_id, actor_user_id, actor_role, action, previous_status, next_status, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [randomUUID(), req.params.milestoneId, rows[0].case_id, session.user.id, session.user.specialistRole || session.user.role, completed ? "MILESTONE_COMPLETED" : nextStatus === "cancelled" ? "MILESTONE_CANCELLED" : "MILESTONE_UPDATED", rows[0].status, nextStatus, JSON.stringify(details), timestamp]);
    await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [randomUUID(), rows[0].case_id, session.user.id, completed ? "LONGITUDINAL_MILESTONE_COMPLETED" : "LONGITUDINAL_MILESTONE_UPDATED", JSON.stringify(details), `Milestone ${nextStatus} by ${session.user.displayName}.`, timestamp]);
    await db.execute("UPDATE referral_cases SET updated_at = ? WHERE id = ?", [timestamp, rows[0].case_id]); res.json({ success: true, status: nextStatus });
  });
  app.get("/api/care-portal/milestones/:milestoneId/audit", async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return;
    const [rows] = await db.query<RowDataPacket[]>("SELECT a.*, m.assigned_team, u.display_name AS actor_name FROM case_milestone_audit_events a JOIN case_milestones m ON m.id = a.milestone_id LEFT JOIN app_users u ON u.id = a.actor_user_id WHERE a.milestone_id = ? ORDER BY a.created_at DESC LIMIT 100", [req.params.milestoneId]);
    if (!rows[0]) return res.status(404).json({ error: "Milestone audit history not found." });
    if (!(await requireScopedCase(session, res, String(rows[0].case_id), "case.view", "Milestone audit history not found."))) return;
    if (!hasMilestonePermission(session, rows[0].assigned_team as SpecialistRole, "read")) return res.status(403).json({ error: "You do not have permission to view this milestone audit history." });
    res.json({ audit: rows.map((row) => ({ id: row.id, milestoneId: row.milestone_id, caseId: row.case_id, actorName: row.actor_name || "Deactivated user", actorRole: row.actor_role, action: row.action, previousStatus: row.previous_status || null, nextStatus: row.next_status || null, details: parseJson<Record<string, unknown>>(row.details_json, {}), createdAt: Number(row.created_at) })) });
  });
  app.get("/api/care-portal/tasks", async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return;
    const team = resolveCareTeam(session, req.query.team); const caseId = typeof req.query.caseId === "string" ? req.query.caseId : null;
    const scope = scopeFor(session, "case.view");
    const [rows] = await db.query<RowDataPacket[]>(`SELECT t.*, c.case_number, m.title AS milestone_title FROM case_tasks t JOIN referral_cases c ON c.id = t.case_id LEFT JOIN case_milestones m ON m.id = t.milestone_id WHERE t.assigned_team = ? AND (? IS NULL OR t.case_id = ?) AND ${scope.sql} ORDER BY FIELD(t.status, 'open', 'in_progress', 'blocked', 'completed', 'cancelled'), t.due_at IS NULL, t.due_at, t.updated_at DESC LIMIT 300`, [team, caseId, caseId, ...scope.params]);
    res.json({ team, tasks: rows.map((row) => ({ id: row.id, caseId: row.case_id, caseNumber: row.case_number, milestoneId: row.milestone_id || null, milestoneTitle: row.milestone_title || null, assignedTeam: row.assigned_team, title: row.title, description: row.description || "", status: row.status, dueAt: row.due_at ? Number(row.due_at) : null, createdAt: Number(row.created_at), updatedAt: Number(row.updated_at), completedAt: row.completed_at ? Number(row.completed_at) : null })) });
  });
  app.post("/api/care-portal/cases/:caseId/tasks", async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return;
    const body = req.body as { assignedTeam?: unknown; title?: unknown; description?: unknown; dueAt?: unknown; milestoneId?: unknown };
    if (!isSpecialistRole(body.assignedTeam) || typeof body.title !== "string" || body.title.trim().length < 3 || body.title.trim().length > 180 || (body.description !== undefined && typeof body.description !== "string") || (body.dueAt !== undefined && body.dueAt !== null && (!Number.isFinite(Number(body.dueAt)) || Number(body.dueAt) < 0))) return res.status(400).json({ error: "Provide a valid assigned team, task title, description, and due date." });
    const assignedTeam = body.assignedTeam as SpecialistRole; if (!hasMilestonePermission(session, assignedTeam, "write")) return res.status(403).json({ error: "You may only create tasks for your assigned care team." });
    if (!(await requireScopedCase(session, res, req.params.caseId, "case.update", "Care coordination case not found."))) return;
    if (body.milestoneId) { const [milestones] = await db.query<RowDataPacket[]>("SELECT id FROM case_milestones WHERE id = ? AND case_id = ? LIMIT 1", [body.milestoneId, req.params.caseId]); if (!milestones[0]) return res.status(400).json({ error: "Linked milestone was not found for this case." }); }
    const id = randomUUID(); const timestamp = now(); await db.execute("INSERT INTO case_tasks (id, case_id, milestone_id, assigned_team, title, description, status, due_at, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?)", [id, req.params.caseId, typeof body.milestoneId === "string" ? body.milestoneId : null, assignedTeam, body.title.trim(), typeof body.description === "string" ? body.description.trim().slice(0, 4000) || null : null, body.dueAt ? Number(body.dueAt) : null, session.user.id, timestamp, session.user.id, timestamp]);
    await syncCaseMilestone({ caseId: req.params.caseId, actorUserId: session.user.id, actorRole: session.user.specialistRole || session.user.role, milestoneType: "task", assignedTeam, title: body.title.trim(), summary: typeof body.description === "string" ? body.description.trim() : "Task created from the care coordination workspace.", status: "open", source: { taskId: id, milestoneId: body.milestoneId || null } });
    await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, 'CASE_TASK_CREATED', ?, ?, ?)", [randomUUID(), req.params.caseId, session.user.id, JSON.stringify({ taskId: id, assignedTeam, milestoneId: body.milestoneId || null }), `Task created for ${assignedTeam}.`, timestamp]); res.status(201).json({ id });
  });
  app.patch("/api/care-portal/tasks/:taskId", async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return; const status = req.body?.status; if (!MILESTONE_STATUSES.includes(status as MilestoneStatus)) return res.status(400).json({ error: "Unsupported task status." });
    const [rows] = await db.query<RowDataPacket[]>("SELECT id, case_id, assigned_team, title, status FROM case_tasks WHERE id = ? LIMIT 1", [req.params.taskId]); if (!rows[0]) return res.status(404).json({ error: "Task not found." }); if (!(await requireScopedCase(session, res, String(rows[0].case_id), "case.update", "Task not found."))) return; const assignedTeam = rows[0].assigned_team as SpecialistRole; const action = status === "completed" ? "complete" : status === "cancelled" ? "cancel" : "write"; if (!hasMilestonePermission(session, assignedTeam, action)) return res.status(403).json({ error: "You do not have permission to update this task." }); if (["completed", "cancelled"].includes(String(rows[0].status))) return res.status(409).json({ error: "Completed or cancelled tasks are immutable." });
    const timestamp = now(); await db.execute("UPDATE case_tasks SET status = ?, updated_by = ?, updated_at = ?, completed_by = ?, completed_at = ? WHERE id = ?", [status, session.user.id, timestamp, status === "completed" ? session.user.id : null, status === "completed" ? timestamp : null, req.params.taskId]); await syncCaseMilestone({ caseId: rows[0].case_id, actorUserId: session.user.id, actorRole: session.user.specialistRole || session.user.role, milestoneType: "task", assignedTeam, title: rows[0].title, summary: `Task ${status}.`, status: status as MilestoneStatus, source: { taskId: req.params.taskId, taskStatus: status } }); await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, 'CASE_TASK_STATUS_UPDATED', ?, ?, ?)", [randomUUID(), rows[0].case_id, session.user.id, JSON.stringify({ taskId: req.params.taskId, status }), `Task marked ${status}.`, timestamp]); res.json({ success: true, status });
  });
  app.get("/api/care-portal/queue", async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return;
    const team = resolveCareTeam(session, req.query.team);
    const queueScope = scopeFor(session, "case.view");
    const [rows] = await db.query<RowDataPacket[]>(`SELECT c.id, c.case_number, c.service_category, c.status, c.priority, c.intake_json, c.created_at, c.updated_at,
      client.display_name AS client_name, client.email AS client_email, assignee.display_name AS assigned_name,
      (SELECT COUNT(*) FROM care_coordination_documents d WHERE d.case_id = c.id) AS document_count,
      (SELECT COUNT(*) FROM care_coordination_documents d JOIN care_document_signatures s ON s.document_id = d.id WHERE d.case_id = c.id) AS signed_document_count,
      (SELECT h.to_team FROM care_team_handoffs h WHERE h.case_id = c.id ORDER BY h.created_at DESC LIMIT 1) AS latest_to_team,
      (SELECT h.status FROM care_team_handoffs h WHERE h.case_id = c.id ORDER BY h.created_at DESC LIMIT 1) AS latest_handoff_status
      FROM referral_cases c LEFT JOIN app_users client ON client.id = c.client_id LEFT JOIN app_users assignee ON assignee.id = c.assigned_to
      WHERE c.status IN ('new', 'in_progress', 'pending') AND (
        ? = 'care_coordinator'
        OR (? = 'intake_specialist' AND NOT EXISTS (SELECT 1 FROM care_team_handoffs h0 WHERE h0.case_id = c.id))
        OR EXISTS (SELECT 1 FROM care_team_handoffs h1 WHERE h1.case_id = c.id AND h1.to_team = ? AND h1.status IN ('pending', 'accepted') AND h1.created_at = (SELECT MAX(h2.created_at) FROM care_team_handoffs h2 WHERE h2.case_id = c.id))
      ) AND ${queueScope.sql} ORDER BY FIELD(c.priority, 'urgent', 'high', 'standard', 'low'), c.updated_at DESC LIMIT 200`, [team, team, team, ...queueScope.params]);
    res.json({ team, cases: rows.map((row) => ({ id: row.id, caseNumber: row.case_number, clientName: row.client_name || "Protected client", clientEmail: row.client_email || null, serviceCategory: row.service_category, status: row.status, priority: row.priority, assignedName: row.assigned_name || null, intake: parseJson<Record<string, unknown>>(row.intake_json, {}), documentCount: Number(row.document_count || 0), signedDocumentCount: Number(row.signed_document_count || 0), latestToTeam: row.latest_to_team || null, latestHandoffStatus: row.latest_handoff_status || null, createdAt: Number(row.created_at), updatedAt: Number(row.updated_at) })) });
  });
  app.get("/api/care-portal/dashboard", async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return;
    const team = resolveCareTeam(session, req.query.team);
    const caseScope = scopeFor(session, "case.view");
    const scope = `(
      ? = 'care_coordinator'
      OR (? = 'intake_specialist' AND NOT EXISTS (SELECT 1 FROM care_team_handoffs h0 WHERE h0.case_id = c.id))
      OR EXISTS (SELECT 1 FROM care_team_handoffs h1 WHERE h1.case_id = c.id AND h1.to_team = ? AND h1.status IN ('pending', 'accepted') AND h1.created_at = (SELECT MAX(h2.created_at) FROM care_team_handoffs h2 WHERE h2.case_id = c.id))
    )`;
    const [activeRows] = await db.query<RowDataPacket[]>(`SELECT COUNT(*) AS active_count FROM referral_cases c WHERE c.status IN ('new', 'in_progress', 'pending') AND ${scope} AND ${caseScope.sql}`, [team, team, team, ...caseScope.params]);
    const [handoffRows] = await db.query<RowDataPacket[]>(`SELECT h.id, h.case_id, h.from_team, h.to_team, h.note, h.created_at, c.case_number, c.service_category, c.priority, client.display_name AS client_name FROM care_team_handoffs h JOIN referral_cases c ON c.id = h.case_id LEFT JOIN app_users client ON client.id = c.client_id WHERE h.to_team = ? AND h.status = 'pending' AND c.status IN ('new', 'in_progress', 'pending') AND ${caseScope.sql} ORDER BY FIELD(c.priority, 'urgent', 'high', 'standard', 'low'), h.created_at ASC LIMIT 30`, [team, ...caseScope.params]);
    const [unsignedRows] = await db.query<RowDataPacket[]>(`SELECT d.id, d.case_id, d.title, d.document_type, d.required_role, d.created_at, d.updated_at, c.case_number, c.service_category, c.priority, client.display_name AS client_name FROM care_coordination_documents d JOIN referral_cases c ON c.id = d.case_id LEFT JOIN app_users client ON client.id = c.client_id WHERE d.status IN ('draft', 'ready') AND (d.required_role IS NULL OR d.required_role = ?) AND NOT EXISTS (SELECT 1 FROM care_document_signatures s WHERE s.document_id = d.id) AND c.status IN ('new', 'in_progress', 'pending') AND ${caseScope.sql} ORDER BY FIELD(c.priority, 'urgent', 'high', 'standard', 'low'), d.updated_at ASC LIMIT 30`, [team, ...caseScope.params]);
    res.json({ team, summary: { activeCases: Number(activeRows[0]?.active_count || 0), pendingHandoffs: handoffRows.length, unsignedDocuments: unsignedRows.length }, pendingHandoffs: handoffRows.map((row) => ({ id: row.id, caseId: row.case_id, caseNumber: row.case_number, clientName: row.client_name || "Protected client", serviceCategory: row.service_category, priority: row.priority, fromTeam: row.from_team, toTeam: row.to_team, note: row.note || "", createdAt: Number(row.created_at) })), unsignedDocuments: unsignedRows.map((row) => ({ id: row.id, caseId: row.case_id, caseNumber: row.case_number, clientName: row.client_name || "Protected client", serviceCategory: row.service_category, priority: row.priority, title: row.title, documentType: row.document_type, requiredRole: row.required_role || null, updatedAt: Number(row.updated_at) })) });
  });
  app.get("/api/care-portal/cases/:caseId", async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return;
    if (!(await requireScopedCase(session, res, req.params.caseId, "case.view", "Care coordination case not found."))) return;
    const [caseRows] = await db.query<RowDataPacket[]>(`SELECT c.*, client.display_name AS client_name, client.email AS client_email, assignee.display_name AS assigned_name FROM referral_cases c LEFT JOIN app_users client ON client.id = c.client_id LEFT JOIN app_users assignee ON assignee.id = c.assigned_to WHERE c.id = ? LIMIT 1`, [req.params.caseId]);
    if (!caseRows[0]) return res.status(404).json({ error: "Care coordination case not found." });
    const [documentRows] = await db.query<RowDataPacket[]>("SELECT * FROM care_coordination_documents WHERE case_id = ? ORDER BY created_at DESC", [req.params.caseId]);
    const [signatureRows] = await db.query<RowDataPacket[]>(`SELECT s.*, u.display_name AS account_name FROM care_document_signatures s LEFT JOIN app_users u ON u.id = s.signer_user_id JOIN care_coordination_documents d ON d.id = s.document_id WHERE d.case_id = ? ORDER BY s.signed_at DESC`, [req.params.caseId]);
    const [handoffRows] = await db.query<RowDataPacket[]>(`SELECT h.*, creator.display_name AS created_by_name, accepter.display_name AS accepted_by_name FROM care_team_handoffs h LEFT JOIN app_users creator ON creator.id = h.created_by LEFT JOIN app_users accepter ON accepter.id = h.accepted_by WHERE h.case_id = ? ORDER BY h.created_at DESC`, [req.params.caseId]);
    res.json({ case: normalizeCase(caseRows[0]), documents: documentRows.map((row) => ({ id: row.id, caseId: row.case_id, documentType: row.document_type, title: row.title, status: row.status, requiredRole: row.required_role || null, requiredSignerRoles: parseJson<string[] | null>(row.required_signer_roles_json, null), body: clinicalFormAllowed(session, row.required_role) ? parseJson<Record<string, unknown>>(row.body_json, {}) : {}, restricted: !clinicalFormAllowed(session, row.required_role), createdAt: Number(row.created_at), updatedAt: Number(row.updated_at) })), signatures: signatureRows.map((row) => ({ id: row.id, documentId: row.document_id, signerName: row.signer_name, signerRole: row.signer_role, signatureMethod: row.signature_method, signatureSha256: row.signature_sha256 || null, consentText: row.consent_text, signedAt: Number(row.signed_at), accountName: row.account_name || null })), handoffs: handoffRows.map((row) => ({ id: row.id, caseId: row.case_id, fromTeam: row.from_team, toTeam: row.to_team, status: row.status, note: row.note || "", createdBy: row.created_by, createdByName: row.created_by_name || null, acceptedByName: row.accepted_by_name || null, createdAt: Number(row.created_at), acceptedAt: row.accepted_at ? Number(row.accepted_at) : null })) });
  });
  app.post("/api/care-portal/cases/:caseId/documents", async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return;
    const body = req.body as { documentType?: unknown; title?: unknown; requiredRole?: unknown; requiredSignerRoles?: unknown; body?: unknown };
    const allowedTypes = ["care_consent", "medicaid_authorization", "release_of_information", "treatment_planning", "peer_support_consent", "referral_handoff"];
    if (typeof body.documentType !== "string" || !allowedTypes.includes(body.documentType) || typeof body.title !== "string" || body.title.trim().length < 3 || body.title.trim().length > 180 || typeof body.body !== "object" || body.body === null || Array.isArray(body.body)) return res.status(400).json({ error: "Provide a document type, title, and structured form data." });
    if (!(await requireScopedCase(session, res, req.params.caseId, "case.update", "Care coordination case not found."))) return;
    if (!clinicalFormAllowed(session, body.requiredRole)) return res.status(403).json({ error: CLINICAL_FORM_FORBIDDEN, code: "clinical_forms_restricted" });
    const id = randomUUID(); const timestamp = now();
    const requiredSignerRoles = Array.isArray(body.requiredSignerRoles) && body.requiredSignerRoles.every((role) => role === "client" || role === "staff") ? Array.from(new Set(body.requiredSignerRoles as string[])) : null;
    try { await db.execute("INSERT INTO care_coordination_documents (id, case_id, document_type, title, status, required_role, required_signer_roles_json, body_json, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?)", [id, req.params.caseId, body.documentType, body.title.trim(), typeof body.requiredRole === "string" && isSpecialistRole(body.requiredRole) ? body.requiredRole : null, requiredSignerRoles ? JSON.stringify(requiredSignerRoles) : null, JSON.stringify(body.body), session.user.id, timestamp, timestamp]); await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, 'CARE_DOCUMENT_CREATED', ?, ?, ?)", [randomUUID(), req.params.caseId, session.user.id, JSON.stringify({ documentId: id, documentType: body.documentType, requiredSignerRoles }), `Care coordination document created by ${session.user.displayName}.`, timestamp]); res.status(201).json({ id, requiredSignerRoles }); } catch (error: any) { res.status(error?.code === "ER_DUP_ENTRY" ? 409 : 500).json({ error: error?.code === "ER_DUP_ENTRY" ? "This document type already exists for the case." : "Unable to create the care document." }); }
  });
  app.patch("/api/care-portal/documents/:documentId", async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return;
    const body = req.body as { title?: unknown; body?: unknown; status?: unknown };
    const [documentRows] = await db.query<RowDataPacket[]>("SELECT id, case_id, status, required_role, document_type FROM care_coordination_documents WHERE id = ? LIMIT 1", [req.params.documentId]); if (!documentRows[0]) return res.status(404).json({ error: "Care document not found." });
    if (isIntakeDocumentType(documentRows[0].document_type)) return res.status(409).json({ error: "Change intake forms from the intake form itself (reopen it before any signature).", code: "intake_form_document" });
    if (!(await requireScopedCase(session, res, String(documentRows[0].case_id), "case.update", "Care document not found."))) return;
    if (!clinicalFormAllowed(session, documentRows[0].required_role)) return res.status(403).json({ error: CLINICAL_FORM_FORBIDDEN, code: "clinical_forms_restricted" });
    if (documentRows[0].status === "signed") return res.status(409).json({ error: "Signed documents are immutable. Create an amended document instead." });
    const updates: string[] = []; const values: Array<string | number | null> = [];
    if (body.title !== undefined) { if (typeof body.title !== "string" || body.title.trim().length < 3 || body.title.trim().length > 180) return res.status(400).json({ error: "Document title must be between 3 and 180 characters." }); updates.push("title = ?"); values.push(body.title.trim()); }
    if (body.body !== undefined) { if (typeof body.body !== "object" || body.body === null || Array.isArray(body.body)) return res.status(400).json({ error: "Document form data must be a structured object." }); updates.push("body_json = ?"); values.push(JSON.stringify(body.body)); }
    if (body.status !== undefined) { if (!['draft', 'ready', 'void'].includes(String(body.status))) return res.status(400).json({ error: "Unsupported document status." }); updates.push("status = ?"); values.push(String(body.status)); }
    if (!updates.length) return res.status(400).json({ error: "No document changes were supplied." }); updates.push("updated_at = ?"); values.push(now()); values.push(req.params.documentId);
    await db.execute(`UPDATE care_coordination_documents SET ${updates.join(", ")} WHERE id = ?`, values); await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, 'CARE_DOCUMENT_UPDATED', ?, ?, ?)", [randomUUID(), documentRows[0].case_id, session.user.id, JSON.stringify({ documentId: req.params.documentId, fields: updates }), `Care document updated by ${session.user.displayName}.`, now()]); res.json({ success: true });
  });
  app.post("/api/care-portal/documents/:documentId/signatures", async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return;
    const body = req.body as { signerName?: unknown; signerRole?: unknown; consentText?: unknown; signatureMethod?: unknown; signatureDataUrl?: unknown };
    if (typeof body.signerName !== "string" || body.signerName.trim().length < 2 || body.signerName.trim().length > 120 || typeof body.signerRole !== "string" || body.signerRole.trim().length < 2 || body.signerRole.trim().length > 40 || typeof body.consentText !== "string" || body.consentText.trim().length < 20 || (body.signatureMethod !== undefined && body.signatureMethod !== "typed_acknowledgement" && body.signatureMethod !== "canvas")) return res.status(400).json({ error: "Enter the signer name, signer role, and acknowledgement text." });
    const [documentRows] = await db.query<RowDataPacket[]>("SELECT id, case_id, status, required_role, required_signer_roles_json, document_type FROM care_coordination_documents WHERE id = ? LIMIT 1", [req.params.documentId]); if (!documentRows[0]) return res.status(404).json({ error: "Care document not found." });
    if (!(await requireScopedCase(session, res, String(documentRows[0].case_id), "case.update", "Care document not found."))) return;
    if (!clinicalFormAllowed(session, documentRows[0].required_role)) return res.status(403).json({ error: CLINICAL_FORM_FORBIDDEN, code: "clinical_forms_restricted" });
    if (documentRows[0].status === "void") return res.status(409).json({ error: "Void documents cannot be signed." });
    const requiredSignerRoles = parseJson<string[] | null>(documentRows[0].required_signer_roles_json, null) || [body.signerRole.trim()];
    if (requiredSignerRoles.length && !requiredSignerRoles.includes(body.signerRole.trim())) return res.status(400).json({ error: `This form requires one of these signer roles: ${requiredSignerRoles.join(", ")}.` });
    const [existing] = await db.query<RowDataPacket[]>("SELECT id FROM care_document_signatures WHERE document_id = ? AND signer_role = ? LIMIT 1", [req.params.documentId, body.signerRole.trim()]); if (existing[0]) return res.status(409).json({ error: `A ${body.signerRole} signature is already recorded.` });
    if (isIntakeDocumentType(documentRows[0].document_type)) {
      // Intake forms: a drawn signature, client first, then staff; a voided (reopened) form takes none.
      const [signedBefore] = await db.query<RowDataPacket[]>("SELECT DISTINCT signer_role FROM care_document_signatures WHERE document_id = ?", [req.params.documentId]);
      const guard = intakeSignatureGuard({ signerRole: body.signerRole.trim(), signedRoles: signedBefore.map((row) => String(row.signer_role)), hasCanvas: typeof body.signatureDataUrl === "string" });
      if (guard) return res.status(409).json({ error: guard, code: "intake_signature_order" });
    }
    let signatureStorageKey: string | null = null; let signatureSha256: string | null = null;
    if (typeof body.signatureDataUrl === "string") { const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(body.signatureDataUrl); if (!match) return res.status(400).json({ error: "Canvas signature must be a PNG data URL." }); const signatureBuffer = Buffer.from(match[1], "base64"); if (signatureBuffer.length < 50 || signatureBuffer.length > 2_000_000) return res.status(400).json({ error: "Canvas signature size is invalid." }); signatureSha256 = createHash("sha256").update(signatureBuffer).digest("hex"); const stored = await storagePut(`care-signatures/${documentRows[0].case_id}/${req.params.documentId}-${body.signerRole}.png`, signatureBuffer, "image/png"); signatureStorageKey = stored.key; }
    const timestamp = now(); await db.execute("INSERT INTO care_document_signatures (id, document_id, signer_user_id, signer_name, signer_role, signature_method, signature_storage_key, signature_sha256, consent_text, signed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [randomUUID(), req.params.documentId, session.user.id, body.signerName.trim(), body.signerRole.trim().slice(0, 40), signatureStorageKey ? "canvas" : "typed_acknowledgement", signatureStorageKey, signatureSha256, body.consentText.trim().slice(0, 4000), timestamp]); const [signedRows] = await db.query<RowDataPacket[]>("SELECT DISTINCT signer_role FROM care_document_signatures WHERE document_id = ?", [req.params.documentId]); const complete = requiredSignerRoles.every((role) => signedRows.some((row) => row.signer_role === role)); await db.execute("UPDATE care_coordination_documents SET status = ?, updated_at = ? WHERE id = ?", [complete ? "signed" : "ready", timestamp, req.params.documentId]); await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, 'CARE_DOCUMENT_SIGNED', ?, ?, ?)", [randomUUID(), documentRows[0].case_id, session.user.id, JSON.stringify({ documentId: req.params.documentId, signerRole: body.signerRole, signatureMethod: signatureStorageKey ? "canvas" : "typed_acknowledgement", complete, signatureSha256 }), `${body.signerRole.trim()} signature recorded for ${body.signerName.trim()}.`, timestamp]); let completedFile: { fileId: string; sha256: string } | null = null; let generationError: { error: string; code: string } | null = null;
    if (complete && isIntakeDocumentType(documentRows[0].document_type)) {
      const outcome = await intakeForms.onCareDocumentSigned(String(documentRows[0].document_type), session.user.id, req);
      if (outcome?.ok) completedFile = { fileId: outcome.fileId, sha256: outcome.sha256 }; else if (outcome) generationError = { error: outcome.error, code: outcome.code };
    }
    res.status(201).json({ success: true, complete, status: complete ? "signed" : "ready", signatureSha256, completedFile, generationError });
  });
  app.post("/api/care-portal/cases/:caseId/handoffs", async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return;
    const body = req.body as { fromTeam?: unknown; toTeam?: unknown; note?: unknown; toAgencyId?: unknown };
    if (!isSpecialistRole(body.fromTeam) || !isSpecialistRole(body.toTeam) || body.fromTeam === body.toTeam || (body.note !== undefined && typeof body.note !== "string") || (body.toAgencyId !== undefined && body.toAgencyId !== null && typeof body.toAgencyId !== "string")) return res.status(400).json({ error: "Choose different valid sending and receiving teams." });
    const scopedCase = await requireScopedCase(session, res, req.params.caseId, "handoff.create", "Care coordination case not found."); if (!scopedCase) return;
    const fromAgencyId = String(scopedCase.agency_id || DEFAULT_AGENCY_ID);
    let toAgencyId = fromAgencyId;
    if (typeof body.toAgencyId === "string" && body.toAgencyId) {
      const [agencyRows] = await db.query<RowDataPacket[]>("SELECT id FROM agencies WHERE id = ? AND is_active = TRUE LIMIT 1", [body.toAgencyId]);
      if (!agencyRows[0]) return res.status(400).json({ error: "Choose an active receiving agency." });
      toAgencyId = body.toAgencyId;
    }
    const id = randomUUID(); const timestamp = now(); await db.execute("INSERT INTO care_team_handoffs (id, case_id, from_team, to_team, status, note, created_by, created_at, from_agency_id, to_agency_id) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)", [id, req.params.caseId, body.fromTeam, body.toTeam, typeof body.note === "string" ? body.note.trim().slice(0, 4000) || null : null, session.user.id, timestamp, fromAgencyId, toAgencyId]); await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, 'CARE_TEAM_HANDOFF_CREATED', ?, ?, ?)", [randomUUID(), req.params.caseId, session.user.id, JSON.stringify({ handoffId: id, fromTeam: body.fromTeam, toTeam: body.toTeam, fromAgencyId, toAgencyId }), `Care team handoff sent to ${body.toTeam}.`, timestamp]); await syncCaseMilestone({ caseId: req.params.caseId, actorUserId: session.user.id, actorRole: session.staff?.role || session.user.specialistRole || session.user.role, milestoneType: "handoff", assignedTeam: body.toTeam as SpecialistRole, title: `Warm handoff to ${body.toTeam}`, summary: typeof body.note === "string" ? body.note.trim() : "Pending receiving-team review.", status: "open", source: { handoffId: id, fromTeam: body.fromTeam, toTeam: body.toTeam } }); res.status(201).json({ id });
  });
  app.patch("/api/care-portal/handoffs/:handoffId", async (req, res) => {
    const session = await requireCareTeam(req, res); if (!session) return;
    const status = req.body?.status; if (!['accepted', 'declined'].includes(status)) return res.status(400).json({ error: "Choose accepted or declined." });
    const timestamp = now(); const [handoffRows] = await db.query<RowDataPacket[]>("SELECT id, case_id, from_team, to_team, to_agency_id FROM care_team_handoffs WHERE id = ? AND status = 'pending' LIMIT 1", [req.params.handoffId]); if (!handoffRows[0]) return res.status(404).json({ error: "Pending handoff not found." });
    // Partner intake, navigators and supervisors respond for their own agency; clinical specialists for their own team.
    if (!canRespondToHandoff(session.staff, { toAgencyId: handoffRows[0].to_agency_id || null, toTeam: handoffRows[0].to_team || null })) return res.status(404).json({ error: "Pending handoff not found." });
    const [result] = await db.execute("UPDATE care_team_handoffs SET status = ?, accepted_by = ?, accepted_at = ? WHERE id = ? AND status = 'pending'", [status, session.user.id, timestamp, req.params.handoffId]); if (!(result as any).affectedRows) return res.status(404).json({ error: "Pending handoff not found." }); await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [randomUUID(), handoffRows[0].case_id, session.user.id, "CARE_TEAM_HANDOFF_STATUS_UPDATED", JSON.stringify({ handoffId: req.params.handoffId, status }), `Warm handoff ${status}.`, timestamp]); await syncCaseMilestone({ caseId: handoffRows[0].case_id, actorUserId: session.user.id, actorRole: session.staff?.role || session.user.specialistRole || session.user.role, milestoneType: "handoff", assignedTeam: handoffRows[0].to_team as SpecialistRole, title: `Warm handoff to ${handoffRows[0].to_team}`, summary: `Receiving team ${status} the handoff.`, status: status === "accepted" ? "in_progress" : "blocked", source: { handoffId: req.params.handoffId, status } }); res.json({ success: true });
  });

  app.get("/api/admin/users", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT u.id, u.email, u.display_name, u.role, u.specialist_role, u.is_active, u.created_at, u.updated_at, u.locked_until,
              m.id AS membership_id, m.role AS staff_role, m.team, m.agency_id, a.name AS agency_name, f.enabled_at AS mfa_enabled_at
       FROM app_users u
       LEFT JOIN staff_memberships m ON m.id = (SELECT m2.id FROM staff_memberships m2 WHERE m2.user_id = u.id AND m2.is_active = TRUE ORDER BY m2.created_at ASC LIMIT 1)
       LEFT JOIN agencies a ON a.id = m.agency_id
       LEFT JOIN staff_mfa_factors f ON f.user_id = u.id
       ORDER BY u.created_at DESC`
    );
    res.json({ users: rows.map((row) => {
      const legacy = legacyStaffRole({ role: row.role, specialistRole: row.specialist_role || null });
      const staffRole = isStaffRole(row.staff_role) ? row.staff_role : legacy;
      return { id: row.id, email: row.email, displayName: row.display_name, role: row.role, specialistRole: row.specialist_role || null, isActive: Boolean(row.is_active), createdAt: Number(row.created_at), updatedAt: Number(row.updated_at), staffRole, staffRoleLabel: staffRole ? STAFF_ROLE_LABELS[staffRole] : null, membershipId: row.membership_id || null, team: row.team || null, agencyId: row.agency_id || (staffRole ? DEFAULT_AGENCY_ID : null), agencyName: row.agency_name || null, mfaEnabled: Boolean(row.mfa_enabled_at), lockedUntil: row.locked_until ? Number(row.locked_until) : null };
    }) });
  });

  // Display name and active state only. Roles, teams and agencies change through memberships.
  app.patch("/api/admin/users/:userId", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    const { displayName, role, specialistRole, isActive } = req.body as { displayName?: string; role?: Role; specialistRole?: SpecialistRole | null; isActive?: boolean };
    if (role !== undefined || specialistRole !== undefined) return res.status(400).json({ error: "Change staff roles and teams through the user's agency membership.", code: "use_membership" });
    if (req.params.userId === session.user.id && isActive === false) return res.status(400).json({ error: "You cannot deactivate your own administrator session." });
    if (displayName !== undefined && (displayName.trim().length < 2 || displayName.trim().length > 100)) return res.status(400).json({ error: "Display name must be between 2 and 100 characters." });
    const updates: string[] = [];
    const values: Array<string | number | boolean | null> = [];
    if (displayName !== undefined) { updates.push("display_name = ?"); values.push(displayName.trim()); }
    if (isActive !== undefined) { updates.push("is_active = ?"); values.push(Boolean(isActive)); }
    if (!updates.length) return res.status(400).json({ error: "No account changes were supplied." });
    updates.push("updated_at = ?"); values.push(now()); values.push(req.params.userId);
    const [result] = await db.execute(`UPDATE app_users SET ${updates.join(", ")} WHERE id = ?`, values);
    if (!(result as any).affectedRows) return res.status(404).json({ error: "Account not found." });
    // Offboarding revokes every session at once. (Caseload reassignment prompts come with the supervisor tools.)
    if (isActive === false) await db.execute("DELETE FROM app_sessions WHERE user_id = ?", [req.params.userId]);
    await recordAdminAudit(session.user.id, isActive === false ? "ACCOUNT_DEACTIVATED" : "ACCOUNT_UPDATED", "user", req.params.userId, { fields: updates.filter((field) => field !== "updated_at").map((field) => field.split(" ")[0]) });
    res.json({ success: true });
  });

  // Admins never type another person's password: they issue a single-use, 30-minute reset link
  // for the person to open themselves. Existing sessions are revoked; MFA stays required.
  app.post("/api/admin/users/:userId/reset-link", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    const [rows] = await db.query<RowDataPacket[]>("SELECT id FROM app_users WHERE id = ? AND is_active = TRUE LIMIT 1", [req.params.userId]);
    if (!rows[0]) return res.status(404).json({ error: "Active account not found." });
    const rawToken = randomBytes(32).toString("hex");
    const timestamp = now();
    const expiresAt = timestamp + 30 * 60 * 1000;
    await db.execute("DELETE FROM password_reset_tokens WHERE user_id = ? OR expires_at < ?", [req.params.userId, timestamp]);
    await db.execute("INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)", [randomUUID(), req.params.userId, createHash("sha256").update(rawToken).digest("hex"), expiresAt, timestamp]);
    await db.execute("DELETE FROM app_sessions WHERE user_id = ?", [req.params.userId]);
    await recordAdminAudit(session.user.id, "PASSWORD_RESET_LINK_ISSUED", "user", req.params.userId, { expiresAt });
    res.status(201).json({ resetUrl: `${publicOrigin(req)}/?reset=${rawToken}`, expiresAt, message: "Send this link to the person directly. It works once, for 30 minutes." });
  });

  // Lost authenticator: clears the factor and recovery codes and signs the person out everywhere.
  app.post("/api/admin/users/:userId/mfa-reset", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    if (req.params.userId === session.user.id) return res.status(400).json({ error: "Another administrator must reset your two-step sign-in." });
    await db.execute("DELETE FROM staff_mfa_recovery_codes WHERE user_id = ?", [req.params.userId]);
    const [result] = await db.execute("DELETE FROM staff_mfa_factors WHERE user_id = ?", [req.params.userId]);
    await db.execute("DELETE FROM app_sessions WHERE user_id = ?", [req.params.userId]);
    await recordAdminAudit(session.user.id, "MFA_RESET", "user", req.params.userId, { hadFactor: Boolean((result as any).affectedRows) });
    res.json({ success: true });
  });

  const AGENCY_TYPES = ["program", "partner"] as const;
  const DSA_STATUSES = ["none", "pending", "signed", "expired"] as const;
  const ACK_MODES = ["on_platform", "signed_link"] as const;
  const normalizeAgency = (row: RowDataPacket) => ({ id: row.id, name: row.name, agencyType: row.agency_type, county: row.county || null, dsaStatus: row.dsa_status, dsaSignedOn: row.dsa_signed_on ? String(row.dsa_signed_on instanceof Date ? row.dsa_signed_on.toISOString().slice(0, 10) : row.dsa_signed_on).slice(0, 10) : null, ackMode: row.ack_mode, isActive: Boolean(row.is_active), memberCount: row.member_count === undefined ? undefined : Number(row.member_count), createdAt: Number(row.created_at), updatedAt: Number(row.updated_at) });
  const agencyInput = (body: Record<string, unknown>, partial: boolean) => {
    const fields: Record<string, string | boolean | null> = {};
    if (!partial || body.name !== undefined) { if (typeof body.name !== "string" || body.name.trim().length < 2 || body.name.trim().length > 160) return { error: "Agency name must be 2 to 160 characters." }; fields.name = body.name.trim(); }
    if (!partial || body.agencyType !== undefined) { const value = body.agencyType ?? "program"; if (!AGENCY_TYPES.includes(value as typeof AGENCY_TYPES[number])) return { error: "Agency type must be program or partner." }; fields.agency_type = String(value); }
    if (body.county !== undefined) { if (body.county !== null && (typeof body.county !== "string" || body.county.length > 80)) return { error: "County must be text." }; fields.county = typeof body.county === "string" ? body.county.trim() || null : null; }
    if (body.dsaStatus !== undefined) { if (!DSA_STATUSES.includes(body.dsaStatus as typeof DSA_STATUSES[number])) return { error: "Unsupported data-sharing agreement status." }; fields.dsa_status = String(body.dsaStatus); }
    if (body.dsaSignedOn !== undefined) { const date = nullableDate(body.dsaSignedOn); if (body.dsaSignedOn !== null && date === null) return { error: "Use YYYY-MM-DD for the agreement date." }; fields.dsa_signed_on = date ?? null; }
    if (body.ackMode !== undefined) { if (!ACK_MODES.includes(body.ackMode as typeof ACK_MODES[number])) return { error: "Acknowledgement mode must be on_platform or signed_link." }; fields.ack_mode = String(body.ackMode); }
    if (partial && body.isActive !== undefined) { if (typeof body.isActive !== "boolean") return { error: "isActive must be true or false." }; fields.is_active = body.isActive; }
    return { fields };
  };

  app.get("/api/admin/agencies", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const [rows] = await db.query<RowDataPacket[]>("SELECT a.*, (SELECT COUNT(*) FROM staff_memberships m WHERE m.agency_id = a.id AND m.is_active = TRUE) AS member_count FROM agencies a ORDER BY a.agency_type, a.name");
    res.json({ agencies: rows.map(normalizeAgency) });
  });

  app.post("/api/admin/agencies", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const parsed = agencyInput(req.body || {}, false);
    if ("error" in parsed) return res.status(400).json({ error: parsed.error });
    const id = randomUUID(); const timestamp = now(); const fields = parsed.fields;
    try {
      await db.execute("INSERT INTO agencies (id, name, agency_type, county, dsa_status, dsa_signed_on, ack_mode, is_active, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, TRUE, ?, ?, ?)", [id, fields.name, fields.agency_type, fields.county ?? null, fields.dsa_status ?? "none", fields.dsa_signed_on ?? null, fields.ack_mode ?? "on_platform", session.user.id, timestamp, timestamp]);
    } catch (error: any) {
      if (error?.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "An agency with that name already exists." });
      throw error;
    }
    await recordAdminAudit(session.user.id, "AGENCY_CREATED", "agency", id, { agencyType: fields.agency_type });
    res.status(201).json({ id });
  });

  app.patch("/api/admin/agencies/:agencyId", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const parsed = agencyInput(req.body || {}, true);
    if ("error" in parsed) return res.status(400).json({ error: parsed.error });
    const entries = Object.entries(parsed.fields);
    if (!entries.length) return res.status(400).json({ error: "No agency changes were supplied." });
    if (req.params.agencyId === DEFAULT_AGENCY_ID && parsed.fields.is_active === false) return res.status(400).json({ error: "The default agency cannot be deactivated." });
    const [result] = await db.execute(`UPDATE agencies SET ${entries.map(([key]) => `${key} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, [...entries.map(([, value]) => value), now(), req.params.agencyId]);
    if (!(result as any).affectedRows) return res.status(404).json({ error: "Agency not found." });
    await recordAdminAudit(session.user.id, "AGENCY_UPDATED", "agency", req.params.agencyId, { fields: entries.map(([key]) => key) });
    res.json({ success: true });
  });

  app.get("/api/admin/memberships", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const agencyId = typeof req.query.agencyId === "string" ? req.query.agencyId : null;
    const [rows] = await db.query<RowDataPacket[]>("SELECT m.id, m.user_id, m.agency_id, m.role, m.team, m.is_active, m.created_at, u.display_name, u.email, a.name AS agency_name FROM staff_memberships m JOIN app_users u ON u.id = m.user_id JOIN agencies a ON a.id = m.agency_id WHERE (? IS NULL OR m.agency_id = ?) ORDER BY a.name, u.display_name", [agencyId, agencyId]);
    res.json({ memberships: rows.map((row) => ({ id: row.id, userId: row.user_id, agencyId: row.agency_id, agencyName: row.agency_name, role: row.role, roleLabel: isStaffRole(row.role) ? STAFF_ROLE_LABELS[row.role] : row.role, team: row.team || null, isActive: Boolean(row.is_active), displayName: row.display_name, email: row.email, createdAt: Number(row.created_at) })) });
  });

  /** Keeps app_users.role / specialist_role (read by older tier checks) in step with the primary membership. */
  const syncLegacyAccount = async (userId: string) => {
    const [rows] = await db.query<RowDataPacket[]>("SELECT role, team FROM staff_memberships WHERE user_id = ? AND is_active = TRUE ORDER BY created_at ASC LIMIT 1", [userId]);
    if (!rows[0] || !isStaffRole(rows[0].role)) return;
    const account = legacyAccountFor(rows[0].role, (rows[0].team as StaffTeam | null) || null);
    await db.execute("UPDATE app_users SET role = ?, specialist_role = ?, updated_at = ? WHERE id = ? AND role <> 'client'", [account.role, account.specialistRole, now(), userId]);
  };

  const membershipChecks = async (role: StaffRole, agencyId: string) => {
    const [agencyRows] = await db.query<RowDataPacket[]>("SELECT id, agency_type FROM agencies WHERE id = ? AND is_active = TRUE LIMIT 1", [agencyId]);
    if (!agencyRows[0]) return "Choose an active agency.";
    if (role === "partner_intake" && agencyRows[0].agency_type !== "partner") return "Partner intake users belong to a partner agency.";
    return null;
  };

  // Adds an existing staff account to another agency (one membership per agency).
  app.post("/api/admin/memberships", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const body = req.body as { userId?: unknown; agencyId?: unknown; role?: unknown; team?: unknown };
    if (typeof body.userId !== "string" || typeof body.agencyId !== "string" || !isStaffRole(body.role)) return res.status(400).json({ error: "Choose a staff account, an agency, and a role." });
    const team = validateRoleTeam(body.role, body.team);
    if (!team.ok) return res.status(400).json({ error: team.error });
    const problem = await membershipChecks(body.role, body.agencyId);
    if (problem) return res.status(400).json({ error: problem });
    const [userRows] = await db.query<RowDataPacket[]>("SELECT id, role FROM app_users WHERE id = ? AND is_active = TRUE LIMIT 1", [body.userId]);
    if (!userRows[0] || userRows[0].role === "client") return res.status(400).json({ error: "Only active staff accounts can join an agency. Invite new staff instead." });
    const id = randomUUID(); const timestamp = now();
    try {
      await db.execute("INSERT INTO staff_memberships (id, user_id, agency_id, role, team, is_active, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, TRUE, ?, ?, ?)", [id, body.userId, body.agencyId, body.role, team.team, session.user.id, timestamp, timestamp]);
    } catch (error: any) {
      if (error?.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "This person already belongs to that agency." });
      throw error;
    }
    await syncLegacyAccount(body.userId);
    await recordAdminAudit(session.user.id, "MEMBERSHIP_CREATED", "membership", id, { userId: body.userId, agencyId: body.agencyId, role: body.role, team: team.team });
    res.status(201).json({ id });
  });

  app.patch("/api/admin/memberships/:membershipId", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const body = req.body as { role?: unknown; team?: unknown; isActive?: unknown };
    const [rows] = await db.query<RowDataPacket[]>("SELECT id, user_id, agency_id, role, team, is_active FROM staff_memberships WHERE id = ? LIMIT 1", [req.params.membershipId]);
    if (!rows[0]) return res.status(404).json({ error: "Membership not found." });
    if (rows[0].user_id === session.user.id) return res.status(400).json({ error: "Another administrator must change your own role." });
    const role = body.role === undefined ? rows[0].role : body.role;
    if (!isStaffRole(role)) return res.status(400).json({ error: "Unsupported staff role." });
    const team = validateRoleTeam(role, body.team === undefined && body.role === undefined ? rows[0].team : body.team);
    if (!team.ok) return res.status(400).json({ error: team.error });
    if (body.isActive !== undefined && typeof body.isActive !== "boolean") return res.status(400).json({ error: "isActive must be true or false." });
    const problem = await membershipChecks(role, String(rows[0].agency_id));
    if (problem) return res.status(400).json({ error: problem });
    const isActive = body.isActive === undefined ? Boolean(rows[0].is_active) : body.isActive;
    await db.execute("UPDATE staff_memberships SET role = ?, team = ?, is_active = ?, updated_at = ? WHERE id = ?", [role, team.team, isActive, now(), req.params.membershipId]);
    await syncLegacyAccount(String(rows[0].user_id));
    // A role change takes effect immediately: the person signs in again under the new role.
    if (role !== rows[0].role || !isActive) await db.execute("DELETE FROM app_sessions WHERE user_id = ?", [rows[0].user_id]);
    await recordAdminAudit(session.user.id, "MEMBERSHIP_UPDATED", "membership", req.params.membershipId, { userId: rows[0].user_id, previousRole: rows[0].role, role, team: team.team, isActive });
    res.json({ success: true });
  });

  app.get("/api/admin/invites", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const [rows] = await db.query<RowDataPacket[]>("SELECT i.id, i.email, i.display_name, i.role, i.team, i.agency_id, i.created_at, i.expires_at, i.accepted_at, i.revoked_at, a.name AS agency_name, u.display_name AS created_by_name FROM invites i JOIN agencies a ON a.id = i.agency_id LEFT JOIN app_users u ON u.id = i.created_by ORDER BY i.created_at DESC LIMIT 200");
    const timestamp = now();
    res.json({ invites: rows.map((row) => ({ id: row.id, email: row.email, displayName: row.display_name || "", role: row.role, roleLabel: isStaffRole(row.role) ? STAFF_ROLE_LABELS[row.role] : row.role, team: row.team || null, agencyId: row.agency_id, agencyName: row.agency_name, createdByName: row.created_by_name || null, createdAt: Number(row.created_at), expiresAt: Number(row.expires_at), status: row.revoked_at ? "revoked" : row.accepted_at ? "accepted" : Number(row.expires_at) <= timestamp ? "expired" : "pending" })) });
  });

  // Invite-only staff accounts: role and agency are preset; the token is shown once and stored hashed.
  app.post("/api/admin/invites", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const body = req.body as { email?: unknown; displayName?: unknown; role?: unknown; agencyId?: unknown; team?: unknown };
    if (!validateEmail(body.email) || !isStaffRole(body.role) || typeof body.agencyId !== "string") return res.status(400).json({ error: "Provide an email, a staff role, and an agency." });
    if (body.displayName !== undefined && body.displayName !== null && (typeof body.displayName !== "string" || body.displayName.trim().length > 100)) return res.status(400).json({ error: "Display name must be 100 characters or fewer." });
    const team = validateRoleTeam(body.role, body.team);
    if (!team.ok) return res.status(400).json({ error: team.error });
    const problem = await membershipChecks(body.role, body.agencyId);
    if (problem) return res.status(400).json({ error: problem });
    const email = (body.email as string).trim().toLowerCase();
    const [existing] = await db.query<RowDataPacket[]>("SELECT id FROM app_users WHERE email = ? LIMIT 1", [email]);
    if (existing[0]) return res.status(409).json({ error: "An account already exists for this email. Add an agency membership instead." });
    const token = newOpaqueToken();
    const id = randomUUID(); const timestamp = now(); const expiresAt = timestamp + INVITE_TTL_MS;
    // One open invite per email: earlier pending invites are revoked.
    await db.execute("UPDATE invites SET revoked_at = ? WHERE email = ? AND accepted_at IS NULL AND revoked_at IS NULL", [timestamp, email]);
    await db.execute("INSERT INTO invites (id, email, display_name, role, agency_id, team, token_hash, created_by, created_at, expires_at, accepted_at, accepted_user_id, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL)", [id, email, typeof body.displayName === "string" ? body.displayName.trim() || null : null, body.role, body.agencyId, team.team, hashToken(token), session.user.id, timestamp, expiresAt]);
    await recordAdminAudit(session.user.id, "INVITE_CREATED", "invite", id, { role: body.role, agencyId: body.agencyId, team: team.team, expiresAt });
    // No mail provider is configured yet, so the link is returned once for the admin to send.
    res.status(201).json({ id, inviteUrl: `${publicOrigin(req)}/?invite=${token}`, expiresAt });
  });

  app.post("/api/admin/invites/:inviteId/revoke", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const [result] = await db.execute("UPDATE invites SET revoked_at = ? WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL", [now(), req.params.inviteId]);
    if (!(result as any).affectedRows) return res.status(404).json({ error: "Open invite not found." });
    await recordAdminAudit(session.user.id, "INVITE_REVOKED", "invite", req.params.inviteId);
    res.json({ success: true });
  });

  app.get("/api/admin/studies", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT s.*, owner.display_name AS owner_name,
        (SELECT COUNT(*) FROM study_memberships m WHERE m.study_id = s.id AND m.is_active = TRUE) AS member_count,
        (SELECT COUNT(*) FROM study_protocol_versions p WHERE p.study_id = s.id) AS protocol_count,
        (SELECT COUNT(*) FROM consent_documents d WHERE d.study_id = s.id) AS consent_document_count
       FROM studies s LEFT JOIN app_users owner ON owner.id = s.owner_user_id ORDER BY s.updated_at DESC`
    );
    res.json({ studies: rows.map(normalizeStudy) });
  });
  app.post("/api/admin/studies", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    const body = req.body as { studyKey?: unknown; title?: unknown; description?: unknown; protocolVersion?: unknown; status?: unknown; ownerUserId?: unknown; startDate?: unknown; endDate?: unknown };
    const studyKey = typeof body.studyKey === "string" ? body.studyKey.trim().toLowerCase() : "";
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const protocolVersion = typeof body.protocolVersion === "string" ? body.protocolVersion.trim() : "";
    const startDate = nullableDate(body.startDate);
    const endDate = nullableDate(body.endDate);
    if (!isSafeKey(studyKey) || title.length < 3 || title.length > 180 || !protocolVersion || (body.status !== undefined && !isStudyStatus(body.status)) || startDate === null || endDate === null) return res.status(400).json({ error: "Provide a valid study key, title, protocol version, status, and ISO dates." });
    if (startDate && endDate && startDate > endDate) return res.status(400).json({ error: "Study end date cannot be before its start date." });
    const ownerUserId = typeof body.ownerUserId === "string" ? body.ownerUserId : session.user.id;
    const [ownerRows] = await db.query<RowDataPacket[]>("SELECT id FROM app_users WHERE id = ? AND is_active = TRUE AND role IN ('admin', 'researcher') LIMIT 1", [ownerUserId]);
    if (!ownerRows[0]) return res.status(400).json({ error: "The study owner must be an active staff account." });
    const id = randomUUID();
    const timestamp = now();
    try {
      await db.execute("INSERT INTO studies (id, study_key, title, description, status, protocol_version, owner_user_id, start_date, end_date, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [id, studyKey, title, typeof body.description === "string" ? body.description.trim().slice(0, 4000) || null : null, isStudyStatus(body.status) ? body.status : "draft", protocolVersion, ownerUserId, startDate || null, endDate || null, session.user.id, timestamp, timestamp]);
      await db.execute("INSERT INTO study_memberships (id, study_id, user_id, membership_role, is_active, created_by, created_at) VALUES (?, ?, ?, 'owner', TRUE, ?, ?)", [randomUUID(), id, ownerUserId, session.user.id, timestamp]);
      await recordAdminAudit(session.user.id, "STUDY_CREATED", "study", id, { studyKey, protocolVersion });
      res.status(201).json({ study: { id, studyKey, title } });
    } catch (error: any) { res.status(error?.code === "ER_DUP_ENTRY" ? 409 : 500).json({ error: error?.code === "ER_DUP_ENTRY" ? "A study with that key already exists." : "Unable to create the study." }); }
  });
  app.patch("/api/admin/studies/:studyId", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    const body = req.body as { title?: unknown; description?: unknown; status?: unknown; protocolVersion?: unknown; ownerUserId?: unknown; startDate?: unknown; endDate?: unknown };
    const updates: string[] = [];
    const values: Array<string | number | null> = [];
    if (body.title !== undefined) { if (typeof body.title !== "string" || body.title.trim().length < 3 || body.title.trim().length > 180) return res.status(400).json({ error: "Study title must be between 3 and 180 characters." }); updates.push("title = ?"); values.push(body.title.trim()); }
    if (body.description !== undefined) { updates.push("description = ?"); values.push(typeof body.description === "string" ? body.description.trim().slice(0, 4000) || null : null); }
    if (body.status !== undefined) { if (!isStudyStatus(body.status)) return res.status(400).json({ error: "Unsupported study status." }); updates.push("status = ?"); values.push(body.status); }
    if (body.protocolVersion !== undefined) { if (typeof body.protocolVersion !== "string" || !body.protocolVersion.trim()) return res.status(400).json({ error: "Protocol version is required." }); updates.push("protocol_version = ?"); values.push(body.protocolVersion.trim()); }
    if (body.ownerUserId !== undefined) { if (typeof body.ownerUserId !== "string") return res.status(400).json({ error: "Choose an active staff study owner." }); const [ownerRows] = await db.query<RowDataPacket[]>("SELECT id FROM app_users WHERE id = ? AND is_active = TRUE AND role IN ('admin', 'researcher') LIMIT 1", [body.ownerUserId]); if (!ownerRows[0]) return res.status(400).json({ error: "The study owner must be an active staff account." }); updates.push("owner_user_id = ?"); values.push(body.ownerUserId); }
    for (const [field, value] of [["start_date", body.startDate], ["end_date", body.endDate]] as const) { if (value !== undefined) { const date = nullableDate(value); if (date === null) return res.status(400).json({ error: "Study dates must use YYYY-MM-DD format." }); updates.push(`${field} = ?`); values.push(date || null); } }
    if (!updates.length) return res.status(400).json({ error: "No study changes were supplied." });
    updates.push("updated_at = ?"); values.push(now()); values.push(req.params.studyId);
    const [result] = await db.execute(`UPDATE studies SET ${updates.join(", ")} WHERE id = ?`, values);
    if (!(result as any).affectedRows) return res.status(404).json({ error: "Study not found." });
    await recordAdminAudit(session.user.id, "STUDY_UPDATED", "study", req.params.studyId, { fields: updates.filter((field) => field !== "updated_at").map((field) => field.split(" ")[0]) });
    res.json({ success: true });
  });
  app.get("/api/admin/studies/:studyId", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    const [studyRows] = await db.query<RowDataPacket[]>("SELECT s.*, owner.display_name AS owner_name FROM studies s LEFT JOIN app_users owner ON owner.id = s.owner_user_id WHERE s.id = ? LIMIT 1", [req.params.studyId]);
    if (!studyRows[0]) return res.status(404).json({ error: "Study not found." });
    const [protocolRows] = await db.query<RowDataPacket[]>("SELECT p.*, u.display_name AS created_by_name FROM study_protocol_versions p LEFT JOIN app_users u ON u.id = p.created_by WHERE p.study_id = ? ORDER BY p.created_at DESC", [req.params.studyId]);
    const [consentRows] = await db.query<RowDataPacket[]>("SELECT d.*, u.display_name AS created_by_name FROM consent_documents d LEFT JOIN app_users u ON u.id = d.created_by WHERE d.study_id = ? ORDER BY d.created_at DESC", [req.params.studyId]);
    const [memberRows] = await db.query<RowDataPacket[]>("SELECT m.*, u.email, u.display_name, u.role FROM study_memberships m JOIN app_users u ON u.id = m.user_id WHERE m.study_id = ? ORDER BY u.display_name", [req.params.studyId]);
    res.json({ study: normalizeStudy(studyRows[0]), protocols: protocolRows.map(normalizeProtocol), consentDocuments: consentRows.map(normalizeConsentDocument), members: memberRows.map((row) => ({ id: row.id, userId: row.user_id, email: row.email, displayName: row.display_name, role: row.role, membershipRole: row.membership_role, isActive: Boolean(row.is_active) })) });
  });
  app.post("/api/admin/studies/:studyId/protocols", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    const body = req.body as { version?: unknown; title?: unknown; summary?: unknown; status?: unknown; effectiveAt?: unknown };
    if (typeof body.version !== "string" || !body.version.trim() || typeof body.title !== "string" || body.title.trim().length < 3 || (body.status !== undefined && !isProtocolStatus(body.status)) || (body.summary !== undefined && (typeof body.summary !== "object" || body.summary === null || Array.isArray(body.summary)))) return res.status(400).json({ error: "Provide a protocol version, title, object summary, and valid status." });
    const [studyRows] = await db.query<RowDataPacket[]>("SELECT id FROM studies WHERE id = ? LIMIT 1", [req.params.studyId]);
    if (!studyRows[0]) return res.status(404).json({ error: "Study not found." });
    const id = randomUUID(); const timestamp = now();
    try { await db.execute("INSERT INTO study_protocol_versions (id, study_id, version, title, summary_json, status, effective_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", [id, req.params.studyId, body.version.trim(), body.title.trim(), JSON.stringify(body.summary || {}), isProtocolStatus(body.status) ? body.status : "draft", typeof body.effectiveAt === "number" ? body.effectiveAt : null, session.user.id, timestamp]); await recordAdminAudit(session.user.id, "PROTOCOL_CREATED", "protocol", id, { studyId: req.params.studyId, version: body.version.trim() }); res.status(201).json({ id }); } catch (error: any) { res.status(error?.code === "ER_DUP_ENTRY" ? 409 : 500).json({ error: error?.code === "ER_DUP_ENTRY" ? "That protocol version already exists for this study." : "Unable to create the protocol version." }); }
  });
  app.patch("/api/admin/protocols/:protocolId", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    const body = req.body as { title?: unknown; summary?: unknown; status?: unknown; effectiveAt?: unknown };
    const updates: string[] = []; const values: Array<string | number | null> = [];
    if (body.title !== undefined) { if (typeof body.title !== "string" || body.title.trim().length < 3) return res.status(400).json({ error: "Protocol title is required." }); updates.push("title = ?"); values.push(body.title.trim()); }
    if (body.summary !== undefined) { if (typeof body.summary !== "object" || body.summary === null || Array.isArray(body.summary)) return res.status(400).json({ error: "Protocol summary must be an object." }); updates.push("summary_json = ?"); values.push(JSON.stringify(body.summary)); }
    if (body.status !== undefined) { if (!isProtocolStatus(body.status)) return res.status(400).json({ error: "Unsupported protocol status." }); updates.push("status = ?"); values.push(body.status); }
    if (body.effectiveAt !== undefined) { if (body.effectiveAt !== null && typeof body.effectiveAt !== "number") return res.status(400).json({ error: "Protocol effective date must be a timestamp." }); updates.push("effective_at = ?"); values.push(body.effectiveAt as number | null); }
    if (!updates.length) return res.status(400).json({ error: "No protocol changes were supplied." }); values.push(req.params.protocolId);
    const [result] = await db.execute(`UPDATE study_protocol_versions SET ${updates.join(", ")} WHERE id = ?`, values);
    if (!(result as any).affectedRows) return res.status(404).json({ error: "Protocol version not found." });
    await recordAdminAudit(session.user.id, "PROTOCOL_UPDATED", "protocol", req.params.protocolId, { fields: updates.map((field) => field.split(" ")[0]) }); res.json({ success: true });
  });
  app.post("/api/admin/studies/:studyId/members", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const body = req.body as { userId?: unknown; membershipRole?: unknown };
    if (typeof body.userId !== "string" || !["owner", "researcher", "data_steward", "reviewer"].includes(String(body.membershipRole || "researcher"))) return res.status(400).json({ error: "Choose a staff account and membership role." });
    const [userRows] = await db.query<RowDataPacket[]>("SELECT id FROM app_users WHERE id = ? AND is_active = TRUE AND role IN ('admin', 'researcher') LIMIT 1", [body.userId]);
    if (!userRows[0]) return res.status(400).json({ error: "Study members must be active staff accounts." });
    try { await db.execute("INSERT INTO study_memberships (id, study_id, user_id, membership_role, is_active, created_by, created_at) VALUES (?, ?, ?, ?, TRUE, ?, ?)", [randomUUID(), req.params.studyId, body.userId, String(body.membershipRole || "researcher"), session.user.id, now()]); await recordAdminAudit(session.user.id, "STUDY_MEMBER_ADDED", "study", req.params.studyId, { userId: body.userId }); res.status(201).json({ success: true }); } catch (error: any) { res.status(error?.code === "ER_DUP_ENTRY" ? 409 : 500).json({ error: error?.code === "ER_DUP_ENTRY" ? "That account is already a member of this study." : "Unable to add the study member." }); }
  });
  app.get("/api/admin/studies/:studyId/research-config", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    const [studyRows] = await db.query<RowDataPacket[]>("SELECT id FROM studies WHERE id = ? LIMIT 1", [req.params.studyId]);
    if (!studyRows[0]) return res.status(404).json({ error: "Study not found." });
    const [dictionaryRows] = await db.query<RowDataPacket[]>(`SELECT d.*, u.display_name AS created_by_name,
      (SELECT COUNT(*) FROM data_dictionary_variables v WHERE v.dictionary_version_id = d.id) AS variable_count
      FROM data_dictionary_versions d LEFT JOIN app_users u ON u.id = d.created_by
      WHERE d.study_id = ? ORDER BY d.created_at DESC`, [req.params.studyId]);
    const [instrumentRows] = await db.query<RowDataPacket[]>(`SELECT i.*, u.display_name AS created_by_name,
      (SELECT COUNT(*) FROM research_instrument_items ii WHERE ii.instrument_id = i.id) AS item_count
      FROM research_instruments i LEFT JOIN app_users u ON u.id = i.created_by
      WHERE i.study_id = ? ORDER BY i.created_at DESC`, [req.params.studyId]);
    res.json({ dictionaries: dictionaryRows.map(normalizeDictionary), instruments: instrumentRows.map(normalizeInstrument) });
  });
  app.get("/api/research/studies/:studyId/research-config", async (req, res) => {
    const session = await requireRole(req, res, ["admin", "researcher"]); if (!session) return;
    if (session.user.role === "researcher") {
      const [membershipRows] = await db.query<RowDataPacket[]>("SELECT id FROM study_memberships WHERE study_id = ? AND user_id = ? AND is_active = TRUE LIMIT 1", [req.params.studyId, session.user.id]);
      if (!membershipRows[0]) return res.status(403).json({ error: "You are not assigned to this study." });
    }
    const [studyRows] = await db.query<RowDataPacket[]>("SELECT id FROM studies WHERE id = ? LIMIT 1", [req.params.studyId]); if (!studyRows[0]) return res.status(404).json({ error: "Study not found." });
    const [dictionaryRows] = await db.query<RowDataPacket[]>(`SELECT d.*, u.display_name AS created_by_name,
      (SELECT COUNT(*) FROM data_dictionary_variables v WHERE v.dictionary_version_id = d.id) AS variable_count
      FROM data_dictionary_versions d LEFT JOIN app_users u ON u.id = d.created_by WHERE d.study_id = ? ORDER BY d.created_at DESC`, [req.params.studyId]);
    const [instrumentRows] = await db.query<RowDataPacket[]>(`SELECT i.*, u.display_name AS created_by_name,
      (SELECT COUNT(*) FROM research_instrument_items ii WHERE ii.instrument_id = i.id) AS item_count
      FROM research_instruments i LEFT JOIN app_users u ON u.id = i.created_by WHERE i.study_id = ? ORDER BY i.created_at DESC`, [req.params.studyId]);
    const [protocolRows] = await db.query<RowDataPacket[]>("SELECT p.*, u.display_name AS created_by_name FROM study_protocol_versions p LEFT JOIN app_users u ON u.id = p.created_by WHERE p.study_id = ? AND p.status = 'active' ORDER BY p.created_at DESC", [req.params.studyId]);
    const [consentRows] = await db.query<RowDataPacket[]>("SELECT d.*, u.display_name AS created_by_name FROM consent_documents d LEFT JOIN app_users u ON u.id = d.created_by WHERE d.study_id = ? AND d.status = 'active' ORDER BY d.created_at DESC", [req.params.studyId]);
    res.json({ dictionaries: dictionaryRows.map(normalizeDictionary), instruments: instrumentRows.map(normalizeInstrument), protocols: protocolRows.map(normalizeProtocol), consentDocuments: consentRows.map(normalizeConsentDocument), readOnly: session.user.role !== "admin" });
  });
  app.post("/api/admin/studies/:studyId/dictionaries", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const body = req.body as { version?: unknown; title?: unknown; description?: unknown; status?: unknown };
    if (typeof body.version !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(body.version.trim()) || typeof body.title !== "string" || body.title.trim().length < 3 || body.title.trim().length > 180 || (body.status !== undefined && !isDictionaryStatus(body.status))) return res.status(400).json({ error: "Provide a valid dictionary version, title, and status." });
    const [studyRows] = await db.query<RowDataPacket[]>("SELECT id FROM studies WHERE id = ? LIMIT 1", [req.params.studyId]); if (!studyRows[0]) return res.status(404).json({ error: "Study not found." });
    const id = randomUUID(); const timestamp = now();
    try { await db.execute("INSERT INTO data_dictionary_versions (id, study_id, version, title, description, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [id, req.params.studyId, body.version.trim(), body.title.trim(), typeof body.description === "string" ? body.description.trim().slice(0, 4000) || null : null, isDictionaryStatus(body.status) ? body.status : "draft", session.user.id, timestamp]); await recordAdminAudit(session.user.id, "DICTIONARY_CREATED", "data-dictionary", id, { studyId: req.params.studyId, version: body.version.trim() }); res.status(201).json({ id }); } catch (error: any) { res.status(error?.code === "ER_DUP_ENTRY" ? 409 : 500).json({ error: error?.code === "ER_DUP_ENTRY" ? "That dictionary version already exists for this study." : "Unable to create the dictionary version." }); }
  });
  app.get("/api/admin/dictionaries/:dictionaryId", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const [dictionaryRows] = await db.query<RowDataPacket[]>("SELECT d.*, u.display_name AS created_by_name FROM data_dictionary_versions d LEFT JOIN app_users u ON u.id = d.created_by WHERE d.id = ? LIMIT 1", [req.params.dictionaryId]);
    if (!dictionaryRows[0]) return res.status(404).json({ error: "Dictionary version not found." });
    const [variableRows] = await db.query<RowDataPacket[]>("SELECT * FROM data_dictionary_variables WHERE dictionary_version_id = ? ORDER BY display_order, variable_key", [req.params.dictionaryId]);
    res.json({ dictionary: normalizeDictionary(dictionaryRows[0]), variables: variableRows.map(normalizeVariable) });
  });
  app.patch("/api/admin/dictionaries/:dictionaryId", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const body = req.body as { title?: unknown; description?: unknown; status?: unknown };
    const [currentRows] = await db.query<RowDataPacket[]>("SELECT status FROM data_dictionary_versions WHERE id = ? LIMIT 1", [req.params.dictionaryId]);
    if (!currentRows[0]) return res.status(404).json({ error: "Dictionary version not found." });
    if (body.status === "draft" && currentRows[0].status !== "draft") return res.status(409).json({ error: "Active or retired dictionary versions cannot be reopened. Create a new version." });
    const updates: string[] = []; const values: Array<string | null> = [];
    if (body.title !== undefined) { if (typeof body.title !== "string" || body.title.trim().length < 3 || body.title.trim().length > 180) return res.status(400).json({ error: "Dictionary title must be between 3 and 180 characters." }); updates.push("title = ?"); values.push(body.title.trim()); }
    if (body.description !== undefined) { updates.push("description = ?"); values.push(typeof body.description === "string" ? body.description.trim().slice(0, 4000) || null : null); }
    if (body.status !== undefined) { if (!isDictionaryStatus(body.status)) return res.status(400).json({ error: "Unsupported dictionary status." }); updates.push("status = ?"); values.push(body.status); }
    if (!updates.length) return res.status(400).json({ error: "No dictionary changes were supplied." }); values.push(req.params.dictionaryId);
    const [result] = await db.execute(`UPDATE data_dictionary_versions SET ${updates.join(", ")} WHERE id = ?`, values);
    if (!(result as any).affectedRows) return res.status(404).json({ error: "Dictionary version not found." });
    await recordAdminAudit(session.user.id, "DICTIONARY_UPDATED", "data-dictionary", req.params.dictionaryId, { fields: updates.map((field) => field.split(" ")[0]) }); res.json({ success: true });
  });
  app.post("/api/admin/dictionaries/:dictionaryId/variables", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const body = req.body as { variableKey?: unknown; label?: unknown; description?: unknown; dataType?: unknown; variableRole?: unknown; unit?: unknown; permissibleValues?: unknown; sourceField?: unknown; isRequired?: unknown; isSensitive?: unknown; isDerived?: unknown; displayOrder?: unknown };
    const variableKey = typeof body.variableKey === "string" ? body.variableKey.trim() : "";
    const label = typeof body.label === "string" ? body.label.trim() : "";
    const permissibleValues = normalizeResearchValueList(body.permissibleValues);
    if (!isSafeKey(variableKey) || variableKey.length > 100 || label.length < 2 || label.length > 180 || !isVariableDataType(body.dataType) || !isVariableRole(body.variableRole || "measure") || !permissibleValues) return res.status(400).json({ error: "Provide a valid variable key, label, data type, role, and permissible values list." });
    const dataType = body.dataType as VariableDataType;
    const variableRole = (body.variableRole || "measure") as VariableRole;
    const [dictionaryRows] = await db.query<RowDataPacket[]>("SELECT id, status FROM data_dictionary_versions WHERE id = ? LIMIT 1", [req.params.dictionaryId]); if (!dictionaryRows[0]) return res.status(404).json({ error: "Dictionary version not found." });
    if (dictionaryRows[0].status !== "draft") return res.status(409).json({ error: "Only draft dictionary versions can be edited. Create a new version for changes." });
    const id = randomUUID();
    try { await db.execute("INSERT INTO data_dictionary_variables (id, dictionary_version_id, variable_key, label, description, data_type, variable_role, unit, permissible_values_json, source_field, is_required, is_sensitive, is_derived, display_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [id, req.params.dictionaryId, variableKey, label, typeof body.description === "string" ? body.description.trim().slice(0, 4000) || null : null, dataType, variableRole, typeof body.unit === "string" ? body.unit.trim().slice(0, 80) || null : null, JSON.stringify(permissibleValues), typeof body.sourceField === "string" ? body.sourceField.trim().slice(0, 120) || null : null, Boolean(body.isRequired), Boolean(body.isSensitive), Boolean(body.isDerived), typeof body.displayOrder === "number" && Number.isInteger(body.displayOrder) ? Math.max(0, Math.min(9999, body.displayOrder)) : 0, now()]); await recordAdminAudit(session.user.id, "DICTIONARY_VARIABLE_CREATED", "data-dictionary-variable", id, { dictionaryId: req.params.dictionaryId, variableKey }); res.status(201).json({ id }); } catch (error: any) { res.status(error?.code === "ER_DUP_ENTRY" ? 409 : 500).json({ error: error?.code === "ER_DUP_ENTRY" ? "That variable key already exists in this dictionary version." : "Unable to create the variable." }); }
  });
  app.patch("/api/admin/dictionary-variables/:variableId", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const [versionRows] = await db.query<RowDataPacket[]>("SELECT d.status FROM data_dictionary_variables v JOIN data_dictionary_versions d ON d.id = v.dictionary_version_id WHERE v.id = ? LIMIT 1", [req.params.variableId]);
    if (!versionRows[0]) return res.status(404).json({ error: "Variable not found." });
    if (versionRows[0].status !== "draft") return res.status(409).json({ error: "Only variables in draft dictionary versions can be edited." });
    const body = req.body as { label?: unknown; description?: unknown; dataType?: unknown; variableRole?: unknown; unit?: unknown; permissibleValues?: unknown; sourceField?: unknown; isRequired?: unknown; isSensitive?: unknown; isDerived?: unknown; displayOrder?: unknown };
    const updates: string[] = []; const values: Array<string | number | boolean | null> = [];
    if (body.label !== undefined) { if (typeof body.label !== "string" || body.label.trim().length < 2 || body.label.trim().length > 180) return res.status(400).json({ error: "Variable label must be between 2 and 180 characters." }); updates.push("label = ?"); values.push(body.label.trim()); }
    if (body.description !== undefined) { updates.push("description = ?"); values.push(typeof body.description === "string" ? body.description.trim().slice(0, 4000) || null : null); }
    if (body.dataType !== undefined) { if (!isVariableDataType(body.dataType)) return res.status(400).json({ error: "Unsupported variable data type." }); updates.push("data_type = ?"); values.push(body.dataType); }
    if (body.variableRole !== undefined) { if (!isVariableRole(body.variableRole)) return res.status(400).json({ error: "Unsupported variable role." }); updates.push("variable_role = ?"); values.push(body.variableRole); }
    if (body.unit !== undefined) { updates.push("unit = ?"); values.push(typeof body.unit === "string" ? body.unit.trim().slice(0, 80) || null : null); }
    if (body.permissibleValues !== undefined) { if (!Array.isArray(body.permissibleValues) || body.permissibleValues.length > 100) return res.status(400).json({ error: "Permissible values must be an array of at most 100 items." }); updates.push("permissible_values_json = ?"); values.push(JSON.stringify(body.permissibleValues)); }
    if (body.sourceField !== undefined) { updates.push("source_field = ?"); values.push(typeof body.sourceField === "string" ? body.sourceField.trim().slice(0, 120) || null : null); }
    for (const [field, value] of [["is_required", body.isRequired], ["is_sensitive", body.isSensitive], ["is_derived", body.isDerived]] as const) { if (value !== undefined) { if (typeof value !== "boolean") return res.status(400).json({ error: "Variable flags must be boolean." }); updates.push(`${field} = ?`); values.push(value); } }
    if (body.displayOrder !== undefined) { if (typeof body.displayOrder !== "number" || !Number.isInteger(body.displayOrder)) return res.status(400).json({ error: "Display order must be an integer." }); updates.push("display_order = ?"); values.push(Math.max(0, Math.min(9999, body.displayOrder))); }
    if (!updates.length) return res.status(400).json({ error: "No variable changes were supplied." }); values.push(req.params.variableId);
    const [result] = await db.execute(`UPDATE data_dictionary_variables SET ${updates.join(", ")} WHERE id = ?`, values); if (!(result as any).affectedRows) return res.status(404).json({ error: "Variable not found." });
    await recordAdminAudit(session.user.id, "DICTIONARY_VARIABLE_UPDATED", "data-dictionary-variable", req.params.variableId, { fields: updates.map((field) => field.split(" ")[0]) }); res.json({ success: true });
  });
  app.post("/api/admin/studies/:studyId/instruments", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const body = req.body as { instrumentKey?: unknown; version?: unknown; title?: unknown; purpose?: unknown; scoringRules?: unknown; status?: unknown; mode?: unknown };
    const instrumentKey = typeof body.instrumentKey === "string" ? body.instrumentKey.trim() : "";
    if (!isSafeKey(instrumentKey) || instrumentKey.length > 100 || typeof body.version !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(body.version.trim()) || typeof body.title !== "string" || body.title.trim().length < 3 || body.title.trim().length > 180 || (body.status !== undefined && !isInstrumentStatus(body.status)) || (body.mode !== undefined && !isInstrumentMode(body.mode))) return res.status(400).json({ error: "Provide a valid instrument key, version, title, status, and mode." });
    const [studyRows] = await db.query<RowDataPacket[]>("SELECT id FROM studies WHERE id = ? LIMIT 1", [req.params.studyId]); if (!studyRows[0]) return res.status(404).json({ error: "Study not found." });
    const id = randomUUID(); const timestamp = now();
    if (body.scoringRules !== undefined && (typeof body.scoringRules !== "object" || body.scoringRules === null || Array.isArray(body.scoringRules))) return res.status(400).json({ error: "Scoring rules must be a JSON object." });
    try { await db.execute("INSERT INTO research_instruments (id, study_id, instrument_key, version, title, purpose, scoring_rules_json, status, mode, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [id, req.params.studyId, instrumentKey, body.version.trim(), body.title.trim(), typeof body.purpose === "string" ? body.purpose.trim().slice(0, 4000) || null : null, body.scoringRules ? JSON.stringify(body.scoringRules) : null, isInstrumentStatus(body.status) ? body.status : "draft", isInstrumentMode(body.mode) ? body.mode : "form", session.user.id, timestamp]); await recordAdminAudit(session.user.id, "INSTRUMENT_CREATED", "research-instrument", id, { studyId: req.params.studyId, instrumentKey, version: body.version.trim() }); res.status(201).json({ id }); } catch (error: any) { res.status(error?.code === "ER_DUP_ENTRY" ? 409 : 500).json({ error: error?.code === "ER_DUP_ENTRY" ? "That instrument version already exists for this study." : "Unable to create the instrument." }); }
  });
  app.get("/api/admin/instruments/:instrumentId", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const [instrumentRows] = await db.query<RowDataPacket[]>("SELECT i.*, u.display_name AS created_by_name FROM research_instruments i LEFT JOIN app_users u ON u.id = i.created_by WHERE i.id = ? LIMIT 1", [req.params.instrumentId]);
    if (!instrumentRows[0]) return res.status(404).json({ error: "Instrument not found." });
    const [itemRows] = await db.query<RowDataPacket[]>(`SELECT ii.*, v.variable_key, v.label AS variable_label
      FROM research_instrument_items ii LEFT JOIN data_dictionary_variables v ON v.id = ii.variable_id
      WHERE ii.instrument_id = ? ORDER BY ii.item_order, ii.item_key`, [req.params.instrumentId]);
    res.json({ instrument: normalizeInstrument(instrumentRows[0]), items: itemRows.map(normalizeInstrumentItem) });
  });
  app.patch("/api/admin/instruments/:instrumentId", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const body = req.body as { title?: unknown; purpose?: unknown; scoringRules?: unknown; status?: unknown; mode?: unknown };
    const [currentRows] = await db.query<RowDataPacket[]>("SELECT status FROM research_instruments WHERE id = ? LIMIT 1", [req.params.instrumentId]);
    if (!currentRows[0]) return res.status(404).json({ error: "Instrument not found." });
    if (body.status === "draft" && currentRows[0].status !== "draft") return res.status(409).json({ error: "Active or retired instrument versions cannot be reopened. Create a new version." });
    const updates: string[] = []; const values: Array<string | null> = [];
    if (body.title !== undefined) { if (typeof body.title !== "string" || body.title.trim().length < 3 || body.title.trim().length > 180) return res.status(400).json({ error: "Instrument title must be between 3 and 180 characters." }); updates.push("title = ?"); values.push(body.title.trim()); }
    if (body.purpose !== undefined) { updates.push("purpose = ?"); values.push(typeof body.purpose === "string" ? body.purpose.trim().slice(0, 4000) || null : null); }
    if (body.scoringRules !== undefined) { if (typeof body.scoringRules !== "object" || body.scoringRules === null || Array.isArray(body.scoringRules)) return res.status(400).json({ error: "Scoring rules must be a JSON object." }); updates.push("scoring_rules_json = ?"); values.push(JSON.stringify(body.scoringRules)); }
    if (body.status !== undefined) { if (!isInstrumentStatus(body.status)) return res.status(400).json({ error: "Unsupported instrument status." }); updates.push("status = ?"); values.push(body.status); }
    if (body.mode !== undefined) { if (!isInstrumentMode(body.mode)) return res.status(400).json({ error: "Unsupported instrument mode." }); updates.push("mode = ?"); values.push(body.mode); }
    if (!updates.length) return res.status(400).json({ error: "No instrument changes were supplied." }); values.push(req.params.instrumentId);
    const [result] = await db.execute(`UPDATE research_instruments SET ${updates.join(", ")} WHERE id = ?`, values); if (!(result as any).affectedRows) return res.status(404).json({ error: "Instrument not found." });
    await recordAdminAudit(session.user.id, "INSTRUMENT_UPDATED", "research-instrument", req.params.instrumentId, { fields: updates.map((field) => field.split(" ")[0]) }); res.json({ success: true });
  });
  app.post("/api/admin/instruments/:instrumentId/items", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const body = req.body as { variableId?: unknown; itemKey?: unknown; itemOrder?: unknown; prompt?: unknown; responseType?: unknown; config?: unknown; isRequired?: unknown };
    const itemKey = typeof body.itemKey === "string" ? body.itemKey.trim() : "";
    if (!isSafeKey(itemKey) || itemKey.length > 100 || typeof body.prompt !== "string" || body.prompt.trim().length < 2 || body.prompt.trim().length > 4000 || !isResponseType(body.responseType) || (body.config !== undefined && (typeof body.config !== "object" || body.config === null || Array.isArray(body.config))) || (body.variableId !== undefined && body.variableId !== null && typeof body.variableId !== "string")) return res.status(400).json({ error: "Provide a valid item key, prompt, response type, configuration, and variable link." });
    const [instrumentRows] = await db.query<RowDataPacket[]>("SELECT id, study_id, status FROM research_instruments WHERE id = ? LIMIT 1", [req.params.instrumentId]); if (!instrumentRows[0]) return res.status(404).json({ error: "Instrument not found." });
    if (instrumentRows[0].status !== "draft") return res.status(409).json({ error: "Only draft instruments can be edited. Create a new version for changes." });
    if (body.variableId) { const [variableRows] = await db.query<RowDataPacket[]>(`SELECT v.id FROM data_dictionary_variables v JOIN data_dictionary_versions d ON d.id = v.dictionary_version_id WHERE v.id = ? AND d.study_id = ? LIMIT 1`, [body.variableId, instrumentRows[0].study_id]); if (!variableRows[0]) return res.status(400).json({ error: "The selected variable must belong to the same study." }); }
    const id = randomUUID();
    try { await db.execute("INSERT INTO research_instrument_items (id, instrument_id, variable_id, item_key, item_order, prompt, response_type, config_json, is_required, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [id, req.params.instrumentId, body.variableId || null, itemKey, typeof body.itemOrder === "number" && Number.isInteger(body.itemOrder) ? Math.max(0, Math.min(9999, body.itemOrder)) : 0, body.prompt.trim().slice(0, 4000), body.responseType, body.config ? JSON.stringify(body.config) : null, Boolean(body.isRequired), now()]); await recordAdminAudit(session.user.id, "INSTRUMENT_ITEM_CREATED", "research-instrument-item", id, { instrumentId: req.params.instrumentId, itemKey }); res.status(201).json({ id }); } catch (error: any) { res.status(error?.code === "ER_DUP_ENTRY" ? 409 : 500).json({ error: error?.code === "ER_DUP_ENTRY" ? "That item key already exists in this instrument." : "Unable to create the instrument item." }); }
  });
  app.patch("/api/admin/instrument-items/:itemId", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const body = req.body as { variableId?: unknown; itemOrder?: unknown; prompt?: unknown; responseType?: unknown; config?: unknown; isRequired?: unknown };
    const [itemRows] = await db.query<RowDataPacket[]>(`SELECT ii.id, i.status, i.study_id FROM research_instrument_items ii JOIN research_instruments i ON i.id = ii.instrument_id WHERE ii.id = ? LIMIT 1`, [req.params.itemId]);
    if (!itemRows[0]) return res.status(404).json({ error: "Instrument item not found." });
    if (itemRows[0].status !== "draft") return res.status(409).json({ error: "Only items in draft instruments can be edited." });
    const updates: string[] = []; const values: Array<string | number | boolean | null> = [];
    if (body.variableId !== undefined) { if (body.variableId !== null && typeof body.variableId !== "string") return res.status(400).json({ error: "Variable link must be a valid ID or null." }); if (body.variableId) { const [variableRows] = await db.query<RowDataPacket[]>(`SELECT v.id FROM data_dictionary_variables v JOIN data_dictionary_versions d ON d.id = v.dictionary_version_id WHERE v.id = ? AND d.study_id = ? LIMIT 1`, [body.variableId, itemRows[0].study_id]); if (!variableRows[0]) return res.status(400).json({ error: "The selected variable must belong to the same study." }); } updates.push("variable_id = ?"); values.push(body.variableId as string | null); }
    if (body.itemOrder !== undefined) { if (typeof body.itemOrder !== "number" || !Number.isInteger(body.itemOrder)) return res.status(400).json({ error: "Item order must be an integer." }); updates.push("item_order = ?"); values.push(Math.max(0, Math.min(9999, body.itemOrder))); }
    if (body.prompt !== undefined) { if (typeof body.prompt !== "string" || body.prompt.trim().length < 2 || body.prompt.trim().length > 4000) return res.status(400).json({ error: "Item prompt must be between 2 and 4000 characters." }); updates.push("prompt = ?"); values.push(body.prompt.trim()); }
    if (body.responseType !== undefined) { if (!isResponseType(body.responseType)) return res.status(400).json({ error: "Unsupported response type." }); updates.push("response_type = ?"); values.push(body.responseType); }
    if (body.config !== undefined) { if (typeof body.config !== "object" || body.config === null || Array.isArray(body.config)) return res.status(400).json({ error: "Item configuration must be an object." }); updates.push("config_json = ?"); values.push(JSON.stringify(body.config)); }
    if (body.isRequired !== undefined) { if (typeof body.isRequired !== "boolean") return res.status(400).json({ error: "Required flag must be boolean." }); updates.push("is_required = ?"); values.push(body.isRequired); }
    if (!updates.length) return res.status(400).json({ error: "No instrument item changes were supplied." }); values.push(req.params.itemId);
    const [result] = await db.execute(`UPDATE research_instrument_items SET ${updates.join(", ")} WHERE id = ?`, values); if (!(result as any).affectedRows) return res.status(404).json({ error: "Instrument item not found." });
    await recordAdminAudit(session.user.id, "INSTRUMENT_ITEM_UPDATED", "research-instrument-item", req.params.itemId, { fields: updates.map((field) => field.split(" ")[0]) }); res.json({ success: true });
  });
  app.post("/api/admin/studies/:studyId/consent-documents", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const body = req.body as { purpose?: unknown; version?: unknown; language?: unknown; title?: unknown; body?: unknown; status?: unknown; effectiveAt?: unknown };
    if (!isConsentPurpose(body.purpose) || typeof body.version !== "string" || !body.version.trim() || typeof body.language !== "string" || !["en", "es"].includes(body.language) || typeof body.title !== "string" || body.title.trim().length < 3 || typeof body.body !== "string" || body.body.trim().length < 20 || (body.status !== undefined && !isConsentStatus(body.status))) return res.status(400).json({ error: "Provide a valid purpose, version, English or Spanish language, title, consent text, and status." });
    const [studyRows] = await db.query<RowDataPacket[]>("SELECT id FROM studies WHERE id = ? LIMIT 1", [req.params.studyId]); if (!studyRows[0]) return res.status(404).json({ error: "Study not found." });
    const id = randomUUID(); const timestamp = now();
    try { await db.execute("INSERT INTO consent_documents (id, study_id, purpose, version, language, title, body, status, effective_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [id, req.params.studyId, body.purpose, body.version.trim(), body.language, body.title.trim(), body.body.trim().slice(0, 20000), isConsentStatus(body.status) ? body.status : "draft", typeof body.effectiveAt === "number" ? body.effectiveAt : null, session.user.id, timestamp]); await recordAdminAudit(session.user.id, "CONSENT_DOCUMENT_CREATED", "consent-document", id, { studyId: req.params.studyId, purpose: body.purpose, version: body.version.trim(), language: body.language }); res.status(201).json({ id }); } catch (error: any) { res.status(error?.code === "ER_DUP_ENTRY" ? 409 : 500).json({ error: error?.code === "ER_DUP_ENTRY" ? "That consent document version already exists for this study, purpose, and language." : "Unable to create the consent document." }); }
  });
  app.patch("/api/admin/consent-documents/:documentId", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]); if (!session) return;
    const body = req.body as { title?: unknown; body?: unknown; status?: unknown; effectiveAt?: unknown };
    const updates: string[] = []; const values: Array<string | number | null> = [];
    if (body.title !== undefined) { if (typeof body.title !== "string" || body.title.trim().length < 3) return res.status(400).json({ error: "Consent title is required." }); updates.push("title = ?"); values.push(body.title.trim()); }
    if (body.body !== undefined) { if (typeof body.body !== "string" || body.body.trim().length < 20) return res.status(400).json({ error: "Consent text must be at least 20 characters." }); updates.push("body = ?"); values.push(body.body.trim().slice(0, 20000)); }
    if (body.status !== undefined) { if (!isConsentStatus(body.status)) return res.status(400).json({ error: "Unsupported consent status." }); updates.push("status = ?"); values.push(body.status); }
    if (body.effectiveAt !== undefined) { if (body.effectiveAt !== null && typeof body.effectiveAt !== "number") return res.status(400).json({ error: "Consent effective date must be a timestamp." }); updates.push("effective_at = ?"); values.push(body.effectiveAt as number | null); }
    if (!updates.length) return res.status(400).json({ error: "No consent document changes were supplied." }); values.push(req.params.documentId);
    const [result] = await db.execute(`UPDATE consent_documents SET ${updates.join(", ")} WHERE id = ?`, values); if (!(result as any).affectedRows) return res.status(404).json({ error: "Consent document not found." });
    await recordAdminAudit(session.user.id, "CONSENT_DOCUMENT_UPDATED", "consent-document", req.params.documentId, { fields: updates.map((field) => field.split(" ")[0]) }); res.json({ success: true });
  });
  app.get("/api/research/studies", async (req, res) => {
    const session = await requireRole(req, res, ["admin", "researcher"]); if (!session) return;
    const query = session.user.role === "admin" ? "" : "JOIN study_memberships m ON m.study_id = s.id AND m.user_id = ? AND m.is_active = TRUE";
    const params = session.user.role === "admin" ? [] : [session.user.id];
    const [rows] = await db.query<RowDataPacket[]>(`SELECT s.*, owner.display_name AS owner_name FROM studies s ${query} LEFT JOIN app_users owner ON owner.id = s.owner_user_id ORDER BY s.updated_at DESC`, params);
    res.json({ studies: rows.map(normalizeStudy) });
  });

  app.get("/api/research/studies/:studyId/participant-controls", async (req, res) => {
    const session = await requireRole(req, res, ["admin", "researcher"]); if (!session) return;
    if (!(await hasStudyAccess(session, req.params.studyId))) return res.status(403).json({ error: "You are not assigned to this study." });
    const [rows] = await db.query<RowDataPacket[]>(`SELECT p.id, p.pseudonym, p.enrollment_status, p.consented_at, p.withdrawn_at, p.retention_until, p.created_at, p.updated_at,
        p.case_id, c.case_number,
        (SELECT COUNT(*) FROM research_assessments a WHERE a.participant_control_id = p.id AND a.status = 'complete') AS assessment_count,
        (SELECT MAX(a.created_at) FROM research_assessments a WHERE a.participant_control_id = p.id AND a.status = 'complete') AS last_assessment_at
      FROM research_participant_controls p JOIN referral_cases c ON c.id = p.case_id
      WHERE p.study_id = ? ORDER BY p.updated_at DESC`, [req.params.studyId]);
        // Research-only accounts get a keyed pseudonym in place of the referral's case number.
    // Study views are pseudonymous for every role; case numbers stay in casework.
    const identified = false;
    res.json({ participants: rows.map((row) => ({ id: row.id, pseudonym: row.pseudonym, participantKey: pseudonymousId(String(row.case_id)), enrollmentStatus: row.enrollment_status, caseNumber: identified ? row.case_number : null, consentedAt: Number(row.consented_at), withdrawnAt: row.withdrawn_at ? Number(row.withdrawn_at) : null, retentionUntil: row.retention_until ? Number(row.retention_until) : null, assessmentCount: Number(row.assessment_count || 0), lastAssessmentAt: row.last_assessment_at ? Number(row.last_assessment_at) : null, createdAt: Number(row.created_at), updatedAt: Number(row.updated_at) })) });
  });

  app.post("/api/research/studies/:studyId/participant-controls", async (req, res) => {
    // Enrolling means choosing an identified referral, so it stays with admins and care-team staff.
    const session = await requireIdentifiedStaff(req, res); if (!session) return;
    if (!(await hasStudyAccess(session, req.params.studyId))) return res.status(403).json({ error: "You are not assigned to this study." });
    const body = req.body as { caseId?: unknown; retentionUntil?: unknown };
    if (typeof body.caseId !== "string") return res.status(400).json({ error: "Choose a case to enroll." });
    if (!(await findScopedCase(session, body.caseId, "research.enroll"))) return res.status(404).json({ error: "A study-linked client case is required." });
    const [caseRows] = await db.query<RowDataPacket[]>("SELECT id, client_id FROM referral_cases WHERE id = ? AND study_id = ? LIMIT 1", [body.caseId, req.params.studyId]);
    if (!caseRows[0] || !caseRows[0].client_id) return res.status(404).json({ error: "A study-linked client case is required." });
    const [consentRows] = await db.query<RowDataPacket[]>("SELECT pc.id FROM participant_consents pc JOIN consent_documents d ON d.id = pc.consent_document_id WHERE pc.study_id = ? AND pc.participant_user_id = ? AND pc.decision = 'granted' AND pc.withdrawn_at IS NULL AND d.status = 'active' ORDER BY pc.decided_at DESC LIMIT 1", [req.params.studyId, caseRows[0].client_id]);
    if (!consentRows[0]) return res.status(409).json({ error: "Active research consent is required before enrollment." });
    const [existingRows] = await db.query<RowDataPacket[]>("SELECT id FROM research_participant_controls WHERE study_id = ? AND case_id = ? LIMIT 1", [req.params.studyId, body.caseId]);
    if (existingRows[0]) return res.status(409).json({ error: "This case is already enrolled in the study." });
    const timestamp = now(); const id = randomUUID(); const pseudonym = `STUDY-${randomBytes(4).toString("hex").toUpperCase()}`;
    const retentionUntil = typeof body.retentionUntil === "number" && Number.isFinite(body.retentionUntil) ? body.retentionUntil : null;
    await db.execute("INSERT INTO research_participant_controls (id, study_id, case_id, pseudonym, enrollment_status, consented_at, retention_until, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'enrolled', ?, ?, ?, ?, ?)", [id, req.params.studyId, body.caseId, pseudonym, timestamp, retentionUntil, session.user.id, timestamp, timestamp]);
    await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, 'RESEARCH_PARTICIPANT_ENROLLED', ?, ?, ?)", [randomUUID(), body.caseId, session.user.id, JSON.stringify({ studyId: req.params.studyId, pseudonym, retentionUntil }), "Participant enrolled using active consent; direct identifiers are excluded from the research record.", timestamp]);
    res.status(201).json({ id, pseudonym, enrollmentStatus: "enrolled", retentionUntil });
  });

  app.patch("/api/research/participant-controls/:controlId/retention", async (req, res) => {
    const session = await requireRole(req, res, ["admin", "researcher"]); if (!session) return;
    const body = req.body as { retentionUntil?: unknown };
    if (body.retentionUntil !== null && (typeof body.retentionUntil !== "number" || !Number.isFinite(body.retentionUntil))) return res.status(400).json({ error: "Retention date must be a timestamp or null." });
    const [rows] = await db.query<RowDataPacket[]>("SELECT id, study_id, case_id FROM research_participant_controls WHERE id = ? LIMIT 1", [req.params.controlId]);
    if (!rows[0] || !(await hasStudyAccess(session, rows[0].study_id))) return res.status(404).json({ error: "Participant control not found." });
    const timestamp = now();
    await db.execute("UPDATE research_participant_controls SET retention_until = ?, updated_at = ? WHERE id = ?", [body.retentionUntil as number | null, timestamp, req.params.controlId]);
    await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, 'RESEARCH_RETENTION_UPDATED', ?, ?, ?)", [randomUUID(), rows[0].case_id, session.user.id, JSON.stringify({ retentionUntil: body.retentionUntil }), "Research retention control updated.", timestamp]);
    res.json({ success: true, retentionUntil: body.retentionUntil });
  });

  app.post("/api/research/participant-controls/:controlId/withdraw", async (req, res) => {
    const session = await requireRole(req, res, ["admin", "researcher"]); if (!session) return;
    const [rows] = await db.query<RowDataPacket[]>("SELECT id, study_id, case_id, enrollment_status FROM research_participant_controls WHERE id = ? LIMIT 1", [req.params.controlId]);
    if (!rows[0] || !(await hasStudyAccess(session, rows[0].study_id))) return res.status(404).json({ error: "Participant control not found." });
    const timestamp = now();
    await db.execute("UPDATE research_participant_controls SET enrollment_status = 'withdrawn', withdrawn_at = ?, updated_at = ? WHERE id = ?", [timestamp, timestamp, req.params.controlId]);
    await db.execute("UPDATE research_assessments SET status = 'withdrawn', withdrawn_at = ? WHERE participant_control_id = ? AND status = 'complete'", [timestamp, req.params.controlId]);
    await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, 'RESEARCH_PARTICIPANT_WITHDRAWN', ?, ?, ?)", [randomUUID(), rows[0].case_id, session.user.id, JSON.stringify({ participantControlId: req.params.controlId }), "Research participation withdrawn; assessment rows are excluded from active research views.", timestamp]);
    res.json({ success: true, enrollmentStatus: "withdrawn", withdrawnAt: timestamp });
  });

  app.get("/api/research/participant-controls/:controlId/assessments", async (req, res) => {
    const session = await requireRole(req, res, ["admin", "researcher"]); if (!session) return;
    const [controlRows] = await db.query<RowDataPacket[]>("SELECT id, study_id, pseudonym FROM research_participant_controls WHERE id = ? LIMIT 1", [req.params.controlId]);
    if (!controlRows[0] || !(await hasStudyAccess(session, controlRows[0].study_id))) return res.status(404).json({ error: "Participant control not found." });
    const [rows] = await db.query<RowDataPacket[]>("SELECT id, instrument_key, instrument_version, response_json, score, status, created_at FROM research_assessments WHERE participant_control_id = ? ORDER BY created_at DESC", [req.params.controlId]);
    res.json({ pseudonym: controlRows[0].pseudonym, assessments: rows.map((row) => ({ id: row.id, instrumentKey: row.instrument_key, instrumentVersion: row.instrument_version, responses: parseJson<Record<string, unknown>>(row.response_json, {}), score: row.score === null ? null : Number(row.score), status: row.status, createdAt: Number(row.created_at) })) });
  });

  app.post("/api/research/participant-controls/:controlId/assessments", async (req, res) => {
    const session = await requireRole(req, res, ["admin", "researcher"]); if (!session) return;
    const body = req.body as { instrumentKey?: unknown; responses?: unknown; score?: unknown };
    const instrumentKey = body.instrumentKey === "phq9" || body.instrumentKey === "prapare" ? body.instrumentKey : "";
    if (!instrumentKey || !body.responses || typeof body.responses !== "object" || Array.isArray(body.responses)) return res.status(400).json({ error: "Choose PHQ-9 or PRAPARE and provide structured responses." });
    // PHQ-9 is a clinical instrument: clinical specialists only, enforced here and never only in the UI.
    if (instrumentKey === "phq9" && !canUseClinicalForm({ role: session.staff?.role, team: session.staff?.team })) return res.status(403).json({ error: CLINICAL_FORM_FORBIDDEN, code: "clinical_forms_restricted" });
    if (instrumentKey === "prapare" && !can(session.staff?.role, "research.study")) return res.status(403).json({ error: "Your role does not include this action.", code: "capability_required" });
    const [controlRows] = await db.query<RowDataPacket[]>("SELECT id, study_id, case_id, enrollment_status FROM research_participant_controls WHERE id = ? LIMIT 1", [req.params.controlId]);
    if (!controlRows[0] || !(await hasStudyAccess(session, controlRows[0].study_id))) return res.status(404).json({ error: "Participant control not found." });
    if (controlRows[0].enrollment_status !== "enrolled") return res.status(409).json({ error: "Withdrawn participants cannot receive new assessments." });
    const responses = body.responses as Record<string, unknown>;
    if (instrumentKey === "phq9") {
      const values = Array.from({ length: 9 }, (_, index) => responses[`q${index + 1}`]);
      if (values.some((value) => !Number.isInteger(value) || Number(value) < 0 || Number(value) > 3)) return res.status(400).json({ error: "PHQ-9 items must be integers from 0 through 3." });
    }
    const score = typeof body.score === "number" && Number.isFinite(body.score) ? body.score : instrumentKey === "phq9" ? Array.from({ length: 9 }, (_, index) => Number(responses[`q${index + 1}`])).reduce((sum, value) => sum + value, 0) : null;
    const timestamp = now(); const id = randomUUID();
    await db.execute("INSERT INTO research_assessments (id, study_id, case_id, participant_control_id, instrument_key, instrument_version, response_json, score, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'complete', ?, ?)", [id, controlRows[0].study_id, controlRows[0].case_id, req.params.controlId, instrumentKey, instrumentKey === "phq9" ? "2.0" : "1.0", JSON.stringify(responses), score, session.user.id, timestamp]);
    await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, 'RESEARCH_ASSESSMENT_RECORDED', ?, ?, ?)", [randomUUID(), controlRows[0].case_id, session.user.id, JSON.stringify({ participantControlId: req.params.controlId, instrumentKey, score, item9SafetyFlag: instrumentKey === "phq9" && Number(responses.q9) > 0 }), "Research assessment recorded without direct identifiers.", timestamp]);
    res.status(201).json({ id, instrumentKey, score, createdAt: timestamp });
  });

  app.get("/api/research/studies/:studyId/export.csv", async (req, res) => {
    const session = await requireRole(req, res, ["admin", "researcher"]); if (!session) return;
    if (!(await hasStudyAccess(session, req.params.studyId))) return res.status(403).json({ error: "You are not assigned to this study." });
    // Row-level (pseudonymous) export: a study member plus a second approver (spec §1, §6).
    const approval = await consumeExportApproval(session, req.query.approval, "research-study-csv", req.params.studyId);
    if (!approval.ok) return res.status(approval.status).json({ error: approval.error, code: "export_approval_required" });
    const [rows] = await db.query<RowDataPacket[]>(`SELECT p.pseudonym, p.enrollment_status, p.retention_until, a.instrument_key, a.instrument_version, a.score, a.status, a.created_at
      FROM research_participant_controls p LEFT JOIN research_assessments a ON a.participant_control_id = p.id AND a.status = 'complete'
      WHERE p.study_id = ? AND p.enrollment_status = 'enrolled' ORDER BY p.pseudonym, a.created_at`, [req.params.studyId]);
    const escape = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const csvRows = [["Study ID", "Enrollment Status", "Retention Until", "Instrument", "Instrument Version", "Score", "Assessment Status", "Recorded At"], ...rows.map((row) => [row.pseudonym, row.enrollment_status, row.retention_until ? new Date(Number(row.retention_until)).toISOString() : "", row.instrument_key, row.instrument_version, row.score, row.status, row.created_at ? new Date(Number(row.created_at)).toISOString() : ""])];
    await db.execute("INSERT INTO generated_reports (id, requested_by, report_type, filters_json, created_at) VALUES (?, ?, ?, ?, ?)", [randomUUID(), session.user.id, "research-deidentified-export", JSON.stringify({ studyId: req.params.studyId }), now()]);
    await recordExportAudit(session, "research-study-pseudonymous-csv", { identified: false, rowCount: rows.length, targetId: req.params.studyId, filters: { studyId: req.params.studyId, approvalId: approval.row.id, approvedBy: approval.row.decided_by } });
    res.setHeader("Content-Type", "text/csv; charset=utf-8"); res.setHeader("Content-Disposition", "attachment; filename=zipshift-research-deidentified.csv"); res.send(csvRows.map((row) => row.map(escape).join(",")).join("\n"));
  });

  // Pathway-audit task events (Route to Help Appendix D3), scoped to study membership. Auditors test public
  // routes; rows hold no client or participant data. The CSV is row-level, so it still needs a second approver.
  const PATHWAY_AUDIT_COLUMNS = "id, study_id, attempt_key, rater_id, scenario_id, scenario_version, listing_id, channel, attempt_date, start_at, end_at, elapsed_seconds, event_sequence_json, contact_status, requirement_encountered, redirect_destination, capacity_status_observed, actionable_contact, dead_end, failure_reason, missingness_code, condition_assignment, tool_version, protocol_version, notes_redacted, created_at";
  const presentPathwayAudit = (row: RowDataPacket): PathwayAuditRecord => {
    let events: PathwayAuditRecord["events"] = [];
    try { const parsed = JSON.parse(String(row.event_sequence_json || "[]")); if (Array.isArray(parsed)) events = parsed; } catch { events = []; }
    const num = (value: unknown) => (value === null || value === undefined ? null : Number(value));
    return {
      id: row.id, studyId: row.study_id, attemptKey: row.attempt_key, raterId: row.rater_id, scenarioId: row.scenario_id, scenarioVersion: row.scenario_version ?? null,
      listingId: row.listing_id, channel: row.channel, attemptDate: row.attempt_date, startAt: num(row.start_at), endAt: num(row.end_at), elapsedSeconds: num(row.elapsed_seconds), events,
      contactStatus: row.contact_status, requirementEncountered: row.requirement_encountered, redirectDestination: row.redirect_destination ?? null, capacityStatusObserved: row.capacity_status_observed ?? null,
      actionableContact: Boolean(Number(row.actionable_contact)), deadEnd: Boolean(Number(row.dead_end)), failureReason: row.failure_reason, missingnessCode: row.missingness_code ?? null,
      conditionAssignment: row.condition_assignment ?? null, toolVersion: row.tool_version ?? null, protocolVersion: row.protocol_version ?? null, notesRedacted: row.notes_redacted ?? null, createdAt: Number(row.created_at),
    };
  };
  const loadPathwayAudits = async (studyId: string) => {
    const [rows] = await db.query<RowDataPacket[]>(`SELECT ${PATHWAY_AUDIT_COLUMNS} FROM pathway_audit_attempts WHERE study_id = ? ORDER BY created_at ASC LIMIT 5000`, [studyId]);
    return rows.map(presentPathwayAudit);
  };

  app.get("/api/research/studies/:studyId/pathway-audits", async (req, res) => {
    const session = await requireRole(req, res, ["admin", "researcher"]); if (!session) return;
    if (!(await hasStudyAccess(session, req.params.studyId))) return res.status(403).json({ error: "You are not assigned to this study." });
    const attempts = await loadPathwayAudits(req.params.studyId);
    res.json({ attempts: [...attempts].reverse(), agreement: interRaterAgreement(attempts) });
  });

  app.post("/api/research/studies/:studyId/pathway-audits", async (req, res) => {
    const session = await requireRole(req, res, ["admin", "researcher"]); if (!session) return;
    if (!(await hasStudyAccess(session, req.params.studyId))) return res.status(403).json({ error: "You are not assigned to this study." });
    const parsed = parsePathwayAuditInput(req.body, (id) => listingsById.has(id));
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    const input = parsed.value;
    const timestamp = now(); const id = randomUUID();
    await db.execute(
      `INSERT INTO pathway_audit_attempts (${PATHWAY_AUDIT_COLUMNS}, recorded_by) VALUES (${PATHWAY_AUDIT_COLUMNS.split(",").map(() => "?").join(", ")}, ?)`,
      [id, req.params.studyId, input.attemptKey, input.raterId, input.scenarioId, input.scenarioVersion, input.listingId, input.channel, input.attemptDate, input.startAt, input.endAt, input.elapsedSeconds,
        JSON.stringify(input.events), input.contactStatus, input.requirementEncountered, input.redirectDestination, input.capacityStatusObserved, input.actionableContact, input.deadEnd, input.failureReason,
        input.missingnessCode, input.conditionAssignment, currentBuildId(), input.protocolVersion, input.notesRedacted, timestamp, session.user.id]
    );
    res.status(201).json({ attempt: { ...input, id, studyId: req.params.studyId, toolVersion: currentBuildId(), createdAt: timestamp } });
  });

  app.get("/api/research/studies/:studyId/pathway-audits.csv", async (req, res) => {
    const session = await requireRole(req, res, ["admin", "researcher"]); if (!session) return;
    if (!(await hasStudyAccess(session, req.params.studyId))) return res.status(403).json({ error: "You are not assigned to this study." });
    // Row-level export: a study member plus a second approver, like the participant export (spec §1, §6).
    const approval = await consumeExportApproval(session, req.query.approval, "pathway-audit-csv", req.params.studyId);
    if (!approval.ok) return res.status(approval.status).json({ error: approval.error, code: "export_approval_required" });
    const attempts = await loadPathwayAudits(req.params.studyId);
    await recordExportAudit(session, "pathway-audit-csv", { identified: false, rowCount: attempts.length, targetId: req.params.studyId, filters: { studyId: req.params.studyId, approvalId: approval.row.id, approvedBy: approval.row.decided_by } });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", "attachment; filename=zipshift-pathway-audit-task-events.csv");
    res.send(pathwayAuditsToCsv(attempts));
  });

  app.get("/api/profile/consents", async (req, res) => {
    const session = await requireRole(req, res, ["client"]); if (!session) return;
    const [rows] = await db.query<RowDataPacket[]>(`SELECT d.*, u.display_name AS created_by_name, pc.decision, pc.decided_at, pc.withdrawn_at
      FROM consent_documents d JOIN studies s ON s.id = d.study_id LEFT JOIN app_users u ON u.id = d.created_by
      LEFT JOIN participant_consents pc ON pc.consent_document_id = d.id AND pc.participant_user_id = ?
        AND pc.id = (SELECT pc2.id FROM participant_consents pc2 WHERE pc2.consent_document_id = d.id AND pc2.participant_user_id = ? ORDER BY pc2.decided_at DESC, pc2.created_at DESC LIMIT 1)
      WHERE s.status = 'active' AND d.status = 'active' ORDER BY s.title, d.purpose, d.language, d.created_at DESC`, [session.user.id, session.user.id]);
    res.json({ consents: rows.map(normalizeConsentDocument) });
  });
  app.post("/api/profile/consents", async (req, res) => {
    const session = await requireRole(req, res, ["client"]); if (!session) return;
    const body = req.body as { documentId?: unknown; decision?: unknown };
    if (typeof body.documentId !== "string" || !isConsentDecision(body.decision)) return res.status(400).json({ error: "Choose a consent document and a valid decision." });
    const [documentRows] = await db.query<RowDataPacket[]>("SELECT d.id, d.study_id FROM consent_documents d JOIN studies s ON s.id = d.study_id WHERE d.id = ? AND d.status = 'active' AND s.status = 'active' LIMIT 1", [body.documentId]);
    if (!documentRows[0]) return res.status(404).json({ error: "That consent document is no longer active." });
    const timestamp = now();
    await db.execute("INSERT INTO participant_consents (id, study_id, consent_document_id, participant_user_id, decision, decided_at, withdrawn_at, source, recorded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'profile', ?, ?)", [randomUUID(), documentRows[0].study_id, documentRows[0].id, session.user.id, body.decision, timestamp, body.decision === "withdrawn" ? timestamp : null, session.user.id, timestamp]);
    res.status(201).json({ success: true, decidedAt: timestamp });
  });

  app.get("/api/global-settings", async (_req, res) => {
    res.json({ settings: await readGlobalEditorSettings() });
  });

  app.get("/api/admin/global-settings", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    const settings = await readGlobalEditorSettings();
    const [revisionRows] = await db.query<RowDataPacket[]>("SELECT r.id, r.setting_key, r.previous_value_json, r.next_value_json, r.created_at, u.display_name AS changed_by FROM admin_global_setting_revisions r LEFT JOIN app_users u ON u.id = r.changed_by ORDER BY r.created_at DESC LIMIT 40");
    res.json({
      settings,
      revisions: revisionRows.map((row) => ({ id: row.id, settingKey: row.setting_key, previousValue: parseJson(row.previous_value_json, null), nextValue: parseJson(row.next_value_json, null), changedBy: row.changed_by || "Administrator", createdAt: Number(row.created_at) })),
    });
  });

  app.patch("/api/admin/global-settings", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    const requested = req.body?.settings as Partial<GlobalEditorSettings> | undefined;
    if (!requested || typeof requested !== "object") return res.status(400).json({ error: "Provide global settings to save." });
    const contrastError = brandColorContrastError(requested.brandColor);
    if (contrastError) return res.status(400).json({ error: contrastError, code: "brand_contrast", ratio: Number((contrastRatio(String(requested.brandColor)) ?? 0).toFixed(2)), minimum: MIN_TEXT_CONTRAST });
    const previous = await readGlobalEditorSettings();
    const next = normalizeGlobalEditorSettings({ ...previous, ...requested });
    const timestamp = now();
    for (const key of Object.keys(next) as Array<keyof GlobalEditorSettings>) {
      if (JSON.stringify(previous[key]) === JSON.stringify(next[key])) continue;
      await db.execute(
        `INSERT INTO admin_global_setting_revisions (id, setting_key, previous_value_json, next_value_json, changed_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [randomUUID(), key, JSON.stringify(previous[key]), JSON.stringify(next[key]), session.user.id, timestamp]
      );
      await db.execute(
        `INSERT INTO admin_global_settings (setting_key, value_json, updated_by, updated_at)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE value_json = VALUES(value_json), updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)`,
        [key, JSON.stringify(next[key]), session.user.id, timestamp]
      );
    }
    await recordAdminAudit(session.user.id, "GLOBAL_SETTINGS_UPDATED", "global-settings", null, { changedKeys: (Object.keys(next) as Array<keyof GlobalEditorSettings>).filter((key) => JSON.stringify(previous[key]) !== JSON.stringify(next[key])) });
    res.json({ settings: next });
  });

  app.post("/api/admin/global-settings/undo", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    const key = req.body?.settingKey as keyof GlobalEditorSettings | undefined;
    const allowedKeys = Object.keys(DEFAULT_GLOBAL_EDITOR_SETTINGS) as Array<keyof GlobalEditorSettings>;
    if (!key || !allowedKeys.includes(key)) return res.status(400).json({ error: "Choose a valid global setting to undo." });
    const [rows] = await db.query<RowDataPacket[]>("SELECT id, previous_value_json FROM admin_global_setting_revisions WHERE setting_key = ? ORDER BY created_at DESC LIMIT 1", [key]);
    if (!rows[0]) return res.status(404).json({ error: "There is no saved change to undo for this setting." });
    const previousValue = parseJson(rows[0].previous_value_json, DEFAULT_GLOBAL_EDITOR_SETTINGS[key]);
    const timestamp = now();
    await db.execute(
      `INSERT INTO admin_global_settings (setting_key, value_json, updated_by, updated_at)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE value_json = VALUES(value_json), updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)`,
      [key, JSON.stringify(previousValue), session.user.id, timestamp]
    );
    await db.execute("DELETE FROM admin_global_setting_revisions WHERE id = ?", [rows[0].id]);
    await recordAdminAudit(session.user.id, "GLOBAL_SETTING_UNDONE", "global-setting", key, { revisionId: rows[0].id });
    res.json({ settings: await readGlobalEditorSettings() });
  });

  app.get("/api/admin/audit", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    const [rows] = await db.query<RowDataPacket[]>("SELECT a.id, a.action, a.target_type, a.target_id, a.details_json, a.created_at, u.display_name AS actor_name FROM admin_audit_log a LEFT JOIN app_users u ON u.id = a.actor_user_id ORDER BY a.created_at DESC LIMIT 100");
    res.json({ entries: rows.map((row) => ({ id: row.id, action: row.action, targetType: row.target_type, targetId: row.target_id, details: parseJson(row.details_json, {}), createdAt: Number(row.created_at), actorName: row.actor_name || "Unknown administrator" })) });
  });

  app.get("/api/admin/pages", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    const [rows] = await db.query<RowDataPacket[]>("SELECT id, slug, title, content_json, is_published, updated_by, created_at, updated_at FROM admin_pages ORDER BY updated_at DESC");
    res.json({ pages: rows.map((row) => ({ id: row.id, slug: row.slug, title: row.title, content: parseJson(row.content_json, {}), isPublished: Boolean(row.is_published), updatedBy: row.updated_by, createdAt: Number(row.created_at), updatedAt: Number(row.updated_at) })) });
  });

  app.get("/api/pages/:slug", async (req, res) => {
    const [rows] = await db.query<RowDataPacket[]>("SELECT slug, title, content_json, updated_at FROM admin_pages WHERE slug = ? AND is_published = TRUE LIMIT 1", [req.params.slug]);
    if (!rows[0]) return res.status(404).json({ error: "Page not found." });
    res.json({ page: { slug: rows[0].slug, title: rows[0].title, content: parseJson(rows[0].content_json, {}), updatedAt: Number(rows[0].updated_at) } });
  });

  app.post("/api/admin/pages", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    const { slug, title, content, isPublished = true } = req.body as { slug?: string; title?: string; content?: Record<string, unknown>; isPublished?: boolean };
    const safeSlug = (slug || "").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "");
    if (!safeSlug || !title?.trim() || !content || typeof content !== "object") return res.status(400).json({ error: "Provide a page slug, title, and content object." });
    const timestamp = now();
    try {
      const id = randomUUID();
      await db.execute("INSERT INTO admin_pages (id, slug, title, content_json, is_published, updated_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [id, safeSlug, title.trim(), JSON.stringify(content), Boolean(isPublished), session.user.id, timestamp, timestamp]);
      await recordAdminAudit(session.user.id, "PAGE_CREATED", "page", id, { slug: safeSlug });
      res.status(201).json({ id, slug: safeSlug });
    } catch (error: any) {
      res.status(error?.code === "ER_DUP_ENTRY" ? 409 : 500).json({ error: error?.code === "ER_DUP_ENTRY" ? "A page with that slug already exists." : "Unable to create the page." });
    }
  });

  app.patch("/api/admin/pages/:pageId", async (req, res) => {
    const session = await requireRole(req, res, ["admin"]);
    if (!session) return;
    const { title, content, isPublished } = req.body as { title?: string; content?: Record<string, unknown>; isPublished?: boolean };
    if (!title?.trim() || !content || typeof content !== "object") return res.status(400).json({ error: "Provide a page title and content object." });
    const timestamp = now();
    const [result] = await db.execute("UPDATE admin_pages SET title = ?, content_json = ?, is_published = ?, updated_by = ?, updated_at = ? WHERE id = ?", [title.trim(), JSON.stringify(content), Boolean(isPublished), session.user.id, timestamp, req.params.pageId]);
    if (!(result as any).affectedRows) return res.status(404).json({ error: "Page not found." });
    await recordAdminAudit(session.user.id, "PAGE_UPDATED", "page", req.params.pageId, { isPublished: Boolean(isPublished) });
    res.json({ success: true });
  });

  app.post("/api/events", async (req, res) => {
    const session = await requireSession(req, res);
    if (!session) return;
    const input = parseCaseEventInput(req.body);
    if (!input) return res.status(400).json({ error: "Invalid case event payload." });
    if (!(await canAccessCase(session, input.caseId, "write"))) return res.status(404).json({ error: "Case not found." });

    try {
      const result = await withMySqlTransaction(db, async (connection) => {
        if (input.idempotencyKey) {
          const [existing] = await connection.query<RowDataPacket[]>(
            "SELECT event_id FROM case_event_idempotency WHERE actor_user_id = ? AND idempotency_key = ? LIMIT 1",
            [session.user.id, input.idempotencyKey]
          );
          if (existing[0]) return { eventId: String(existing[0].event_id), replayed: true };
        }

        const eventId = randomUUID();
        await connection.execute(
          "INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, build_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          [eventId, input.caseId, session.user.id, input.eventType, JSON.stringify(input.eventData), input.note || null, currentBuildId(), now()]
        );
        if (input.idempotencyKey) {
          await connection.execute(
            "INSERT INTO case_event_idempotency (id, actor_user_id, idempotency_key, case_id, event_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            [randomUUID(), session.user.id, input.idempotencyKey, input.caseId, eventId, now()]
          );
        }
        return { eventId, replayed: false };
      });
      res.status(result.replayed ? 200 : 201).json({ success: true, ...result });
    } catch (error: any) {
      if (error?.code === "ER_DUP_ENTRY" && input.idempotencyKey) {
        const [existing] = await db.query<RowDataPacket[]>("SELECT event_id FROM case_event_idempotency WHERE actor_user_id = ? AND idempotency_key = ? LIMIT 1", [session.user.id, input.idempotencyKey]);
        if (existing[0]) return res.status(200).json({ success: true, eventId: String(existing[0].event_id), replayed: true });
      }
      throw error;
    }
  });

  app.all("/api/*", (_req, res) => res.status(404).json({ error: "API route not found." }));

  if (serveStatic) {
    const staticPath = process.env.NODE_ENV === "production" ? path.resolve(__dirname, "public") : path.resolve(__dirname, "..", "dist", "public");
    app.use(express.static(staticPath));
    app.get("*", (_req, res) => res.sendFile(path.join(staticPath, "index.html")));
  }

  app.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    if (isDatabaseConnectionError(error)) {
      console.error("ZipShift database unavailable", error.message);
      const code = error instanceof DatabaseUnavailableError ? error.code : "db_unavailable";
      res.status(503).json({ error: "The database is temporarily unavailable. Please try again shortly.", code });
      return;
    }
    console.error(error);
    res.status(500).json({ error: "An unexpected server error occurred." });
  });

  return app;
}

/** Starts the HTTP server on `PORT` or the default application port. */
export async function startServer() {
  const app = await createZipShiftApp();
  // Warm the schema in the background so the first request is fast; failures retry on demand.
  if (isDatabaseConfigured()) ensureDatabaseReady(prepareDatabase).catch((error) => console.error("ZipShift database preparation failed; it will retry on the next request.", error instanceof Error ? error.message : error));
  const server = createServer(app);
  const port = Number(process.env.PORT || 3000);
  server.listen(port, () => console.log(`ZipShift API server listening on port ${port}`));
  return server;
}

serverModuleReady = true;

// Serverless runtimes import this module for createZipShiftApp and must not open a port.
if (process.env.VITEST !== "true" && !process.env.VERCEL && process.env.ZIPSHIFT_SERVERLESS !== "1") {
  startServer().catch((error) => {
    console.error("Unable to start ZipShift API server", error);
    process.exitCode = 1;
  });
}
