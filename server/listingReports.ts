import { isListingProblemReason, type DirectoryListing, type ListingReport, type ListingReportStatus } from "../shared/directory";

/**
 * The directory steward's queue of listing problem reports (Route to Help §6:
 * every record carries a correction route). Reports live in `work_items`
 * (kind `directory_report`): anonymous public reports from
 * POST /api/directory/listings/:id/report and the dead-end reports the
 * handoff state machine raises. Open = state 'open'; resolved = state 'done'.
 */

export const LISTING_REPORT_SELECT =
  "SELECT id, source_type, source_id, state, payload_json, created_at, completed_at FROM work_items WHERE kind = 'directory_report'";

export type ListingReportRow = {
  id: string;
  source_type: string;
  source_id: string;
  state: string;
  payload_json: string | null;
  created_at: number | string;
  completed_at: number | string | null;
};

function parsePayload(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "string") return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** One queue row for staff. Handoff-sourced rows never expose the handoff or case they came from. */
export function presentListingReport(row: ListingReportRow, listingsById: ReadonlyMap<string, Pick<DirectoryListing, "id" | "name">>): ListingReport {
  const payload = parsePayload(row.payload_json);
  const fromHandoff = row.source_type === "handoff";
  const providerId = typeof payload.providerId === "string" && payload.providerId ? payload.providerId : fromHandoff ? null : row.source_id;
  const listing = providerId ? listingsById.get(providerId) : undefined;
  const reason = isListingProblemReason(payload.reason) ? payload.reason : fromHandoff ? "dead_end" : null;
  return {
    id: row.id,
    listingId: providerId,
    listingName: listing?.name ?? null,
    reason,
    note: typeof payload.note === "string" && payload.note ? payload.note : null,
    source: fromHandoff ? "handoff_dead_end" : "public_report",
    status: row.state === "open" ? "open" : "resolved",
    createdAt: Number(row.created_at),
    resolvedAt: row.completed_at === null || row.completed_at === undefined ? null : Number(row.completed_at),
  };
}

/** SQL filter for ?status=open|resolved|all (default open). */
export function listingReportStatusFilter(status: unknown): { sql: string; status: ListingReportStatus | "all" } {
  if (status === "resolved") return { sql: " AND state <> 'open'", status: "resolved" };
  if (status === "all") return { sql: "", status: "all" };
  return { sql: " AND state = 'open'", status: "open" };
}
