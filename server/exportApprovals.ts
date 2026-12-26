import { containsLikelyIdentifier } from "../shared/privacyText";

/**
 * Second-approver exports (staff workflow spec §1 and §6, PR 1).
 *
 * Row-level exports (the identified case CSV and the pseudonymous study CSV)
 * need a request and a second person's approval before they run:
 *
 *   requested (pending) → approved | denied;  approved → used once.
 *
 * - The requester names the scope: an agency for the case CSV, a study for the
 *   study CSV, and a reason (10–500 characters, no identifiers).
 * - Only an administrator who is not the requester can approve or deny.
 * - An approval is single-use, works only for the person who asked, for the
 *   same export and scope, within 24 hours of approval.
 * - Without a valid approval the export answers 403.
 */

export const EXPORT_TYPES = {
  "case-report-csv": { scopeType: "agency", label: "Identified case CSV (one agency)" },
  "research-study-csv": { scopeType: "study", label: "Pseudonymous study CSV" },
  "pathway-audit-csv": { scopeType: "study", label: "Pathway-audit task-event CSV" },
} as const;

export type ExportType = keyof typeof EXPORT_TYPES;
export type ExportScopeType = (typeof EXPORT_TYPES)[ExportType]["scopeType"];

export const APPROVAL_VALID_MS = 24 * 60 * 60 * 1000;
export const PENDING_VALID_MS = 7 * 24 * 60 * 60 * 1000;
export const REASON_MIN = 10;
export const REASON_MAX = 500;

const SCOPE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export function isExportType(value: unknown): value is ExportType {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(EXPORT_TYPES, value);
}

export type ExportRequestInput = { exportType: ExportType; scopeType: ExportScopeType; scopeId: string; reason: string };

/** Validates a request body. Returns the clean input or a 400 message. */
export function parseExportRequest(body: unknown): { ok: true; value: ExportRequestInput } | { ok: false; error: string } {
  const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (!isExportType(input.exportType)) return { ok: false, error: "Choose a supported export." };
  const scopeType = EXPORT_TYPES[input.exportType].scopeType;
  const rawScope = scopeType === "agency" ? input.agencyId : input.studyId;
  const scopeId = typeof rawScope === "string" ? rawScope.trim() : "";
  if (!SCOPE_ID.test(scopeId)) return { ok: false, error: scopeType === "agency" ? "Choose the agency whose cases you need." : "Choose the study to export." };
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < REASON_MIN || reason.length > REASON_MAX) return { ok: false, error: `Give a reason of ${REASON_MIN} to ${REASON_MAX} characters.` };
  if (containsLikelyIdentifier(reason)) return { ok: false, error: "Leave names, phone numbers, emails, dates of birth and ID numbers out of the reason." };
  return { ok: true, value: { exportType: input.exportType, scopeType, scopeId, reason } };
}

export type ExportApprovalRow = {
  id: string;
  export_type: string;
  scope_type: string;
  scope_id: string;
  status: string;
  requested_by: string;
  requested_at: number | string;
  decided_by: string | null;
  decided_at: number | string | null;
  used_at: number | string | null;
};

export type ApprovalDecision = { ok: true } | { ok: false; status: 403 | 404 | 409; error: string };

/** Whether this administrator may decide this request. */
export function canDecideExportRequest(approver: { id: string; role: string }, row: ExportApprovalRow, nowMs: number): ApprovalDecision {
  if (approver.role !== "admin") return { ok: false, status: 403, error: "Only an administrator can approve exports." };
  if (approver.id === row.requested_by) return { ok: false, status: 403, error: "A second person must approve this export; you cannot approve your own request." };
  if (row.status !== "pending") return { ok: false, status: 409, error: "This export request was already decided." };
  if (nowMs - Number(row.requested_at) > PENDING_VALID_MS) return { ok: false, status: 409, error: "This export request has expired. Ask for a new one." };
  return { ok: true };
}

/** Whether this approval lets this person run this export now. */
export function checkExportApproval(row: ExportApprovalRow | null | undefined, use: { requesterId: string; exportType: ExportType; scopeId: string; nowMs: number }): ApprovalDecision {
  const denied = (error: string): ApprovalDecision => ({ ok: false, status: 403, error });
  if (!row) return denied("This export needs a second approver. Request it, and download it once an administrator approves.");
  if (row.export_type !== use.exportType || row.scope_id !== use.scopeId) return denied("This approval is for a different export.");
  if (row.requested_by !== use.requesterId) return denied("Only the person who asked for this export can download it.");
  if (row.status !== "approved" || !row.decided_by || row.decided_by === row.requested_by) return denied("This export has not been approved by a second person yet.");
  if (row.used_at) return denied("This approval was already used. Request the export again.");
  if (!row.decided_at || use.nowMs - Number(row.decided_at) > APPROVAL_VALID_MS) return denied("This approval has expired. Request the export again.");
  return { ok: true };
}

/** Client-safe view of a request (no reason text beyond what the requester typed). */
export function presentExportRequest(row: ExportApprovalRow & { reason?: string | null }, viewerId: string, nowMs: number) {
  const decidedAt = row.decided_at === null ? null : Number(row.decided_at);
  const expired = row.status === "approved" ? (decidedAt === null || nowMs - decidedAt > APPROVAL_VALID_MS) : row.status === "pending" && nowMs - Number(row.requested_at) > PENDING_VALID_MS;
  return {
    id: row.id,
    exportType: row.export_type,
    scopeType: row.scope_type,
    scopeId: row.scope_id,
    reason: row.reason ?? null,
    status: row.used_at ? "used" : expired ? "expired" : row.status,
    mine: row.requested_by === viewerId,
    requestedAt: Number(row.requested_at),
    decidedAt,
  };
}
