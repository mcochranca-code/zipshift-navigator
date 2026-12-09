import { randomUUID } from "node:crypto";
import { currentBuildId } from "./buildInfo";

/**
 * Append-only access audit (staff workflow spec §6, PR 1).
 *
 * `access_audit` records who looked at identified case data, who exported or
 * approved an export, break-glass use (with its reason), account, role, MFA and
 * invite changes, and sign-ins. Rows are only ever inserted: no code path
 * updates or deletes them (a test enforces this). Rows never carry client
 * names, contact details or free text from a case; targets are record IDs.
 *
 * The existing `admin_audit_log` DATA_EXPORTED rows continue alongside this.
 */

export const ACCESS_AUDIT_ACTIONS = [
  "LOGIN_SUCCEEDED",
  "LOGIN_FAILED",
  "LOGOUT",
  "CASE_LIST_VIEWED",
  "CASE_VIEWED",
  "CASE_FILE_VIEWED",
  "ENCOUNTER_VIEWED",
  "EXPORT_DOWNLOADED",
  "EXPORT_REQUESTED",
  "EXPORT_APPROVED",
  "EXPORT_DENIED",
  "BREAK_GLASS",
  "ACCOUNT_CHANGED",
  "MFA_CHANGED",
  "MFA_FAILED",
  "INVITE_CHANGED",
] as const;

export type AccessAuditAction = (typeof ACCESS_AUDIT_ACTIONS)[number];

export type AuditClassification = { action: AccessAuditAction; targetType: string | null; targetId: string | null; staffOnly: boolean };

const ok = (status: number) => status >= 200 && status < 300;
const refused = (status: number) => status >= 400 && status < 500;

/**
 * Decides whether a finished API request is an auditable access, from its
 * method, path (no query string) and status. Returns null when it is not.
 * `staffOnly` rows are written only for staff sessions (a client reading their
 * own referral is not an access to someone else's record).
 */
export function classifyAuditedRequest(method: string, rawPath: string, status: number): AuditClassification | null {
  const verb = method.toUpperCase();
  const path = (rawPath.split("?")[0].replace(/\/+$/, "") || "/");
  const read = verb === "GET" || verb === "HEAD";
  const hit = (action: AccessAuditAction, targetType: string | null = null, targetId: string | null = null, staffOnly = false): AuditClassification => ({ action, targetType, targetId, staffOnly });
  let match: RegExpExecArray | null;

  // Sign-in and sign-out.
  if (verb === "POST" && path === "/api/auth/login") return ok(status) ? hit("LOGIN_SUCCEEDED", "session") : refused(status) ? hit("LOGIN_FAILED", "session") : null;
  if (verb === "POST" && path === "/api/auth/logout") return ok(status) ? hit("LOGOUT", "session") : null;

  // Account, MFA, invite and break-glass changes (any route shape, so new routes are covered).
  if (!read) {
    if (/break-?glass/i.test(path)) {
      match = /\/cases\/([^/]+)/.exec(path);
      return ok(status) ? hit("BREAK_GLASS", "case", match?.[1] ?? null) : null;
    }
    if (/\/mfa(\/|$)/i.test(path)) return ok(status) ? hit("MFA_CHANGED", "account") : refused(status) ? hit("MFA_FAILED", "account") : null;
    if (/\/invites?(\/|$)/i.test(path)) return ok(status) ? hit("INVITE_CHANGED", "invite", /\/invites?\/([^/]+)/i.exec(path)?.[1] ?? null) : null;
    if ((match = /^\/api\/(?:admin|staff)\/users(?:\/([^/]+))?/.exec(path))) return ok(status) ? hit("ACCOUNT_CHANGED", "account", match[1] ?? null) : null;
    if ((match = /^\/api\/admin\/(memberships|agencies)(?:\/([^/]+))?/.exec(path))) return ok(status) ? hit("ACCOUNT_CHANGED", match[1] === "agencies" ? "agency" : "membership", match[2] ?? null) : null;
    if (verb === "POST" && path === "/api/exports/requests") return ok(status) ? hit("EXPORT_REQUESTED", "export_request") : null;
    if ((match = /^\/api\/admin\/export-requests\/([^/]+)\/(approve|deny)$/.exec(path))) return ok(status) ? hit(match[2] === "approve" ? "EXPORT_APPROVED" : "EXPORT_DENIED", "export_request", match[1]) : null;
    return null;
  }

  if (!ok(status)) return null;

  // Exports: anything that downloads a file.
  if (/\/export(\.[a-z]+)?$/i.test(path) || /\.csv$/i.test(path)) return hit("EXPORT_DOWNLOADED", "export", path, false);

  // Identified case views by staff.
  if (path === "/api/staff/cases" || /^\/api\/care-portal\/(queue|dashboard|milestones|tasks)$/.test(path)) return hit("CASE_LIST_VIEWED", "case_list", null, true);
  if ((match = /^\/api\/care-portal\/files\/([^/]+)\/download$/.exec(path))) return hit("CASE_FILE_VIEWED", "case_file", match[1], true);
  if ((match = /^\/api\/staff\/yellowbook\/([^/]+)\/events$/.exec(path))) return hit("ENCOUNTER_VIEWED", "encounter", match[1], true);
  if ((match = /^\/api\/(?:staff\/cases|care-portal\/cases|staff\/yellowbook\/cases|cases)\/([^/]+)(\/.*)?$/.exec(path)) && match[1] !== "mine") return hit("CASE_VIEWED", "case", match[1], true);
  return null;
}

export type AccessAuditEntry = {
  action: AccessAuditAction;
  actorUserId: string | null;
  actorRole: string | null;
  accessTier: string | null;
  targetType: string | null;
  targetId: string | null;
  reason?: string | null;
  httpMethod?: string | null;
  httpStatus?: number | null;
  details?: Record<string, unknown>;
};

export interface AuditWriter {
  // Matches mysql2's Pool.execute; the params are plain strings, numbers and nulls.
  execute(sql: string, params: Array<string | number | null>): Promise<unknown>;
}

export const ACCESS_AUDIT_INSERT_SQL =
  "INSERT INTO access_audit (id, actor_user_id, actor_role, access_tier, action, target_type, target_id, reason, http_method, http_status, details_json, build_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";

/** Appends one row to access_audit. */
export async function recordAccessAudit(db: AuditWriter, entry: AccessAuditEntry, nowMs = Date.now()) {
  await db.execute(ACCESS_AUDIT_INSERT_SQL, [
    randomUUID(),
    entry.actorUserId,
    entry.actorRole,
    entry.accessTier,
    entry.action,
    entry.targetType,
    entry.targetId ? String(entry.targetId).slice(0, 120) : null,
    entry.reason ? String(entry.reason).slice(0, 500) : null,
    entry.httpMethod ?? null,
    entry.httpStatus ?? null,
    JSON.stringify(entry.details || {}),
    currentBuildId(),
    nowMs,
  ]);
}
