import { useEffect, useState } from "react";
import { Flag } from "lucide-react";
import { Badge, Button, Card, StatePanel } from "./kit/Kit";
import type { ListingReport, ListingReportStatus } from "../../../shared/directory";
import { PROBLEM_REASON_LABELS } from "../../../shared/directoryText";

type Filter = ListingReportStatus | "all";

/**
 * Directory steward queue (Route to Help §6: every record has a route for reporting errors).
 * Shows anonymous "Report a problem" submissions and handoff dead ends with the listing, reason,
 * optional redacted note and time. Stewards and administrators mark them resolved (or reopen);
 * other directory.edit roles read only. Reports never carry who sent them or a case.
 */
export default function ListingReportsPanel({ fetcher = fetch }: { fetcher?: typeof fetch }) {
  const [filter, setFilter] = useState<Filter>("open");
  const [reports, setReports] = useState<ListingReport[]>([]);
  const [canResolve, setCanResolve] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");

  const load = async (status: Filter) => {
    setLoading(true); setError("");
    try {
      const response = await fetcher(`/api/staff/directory/reports?status=${status}`, { credentials: "include" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((body as { error?: string }).error || "Unable to load listing reports.");
      setReports((body as { reports: ListingReport[] }).reports || []);
      setCanResolve(Boolean((body as { canResolve?: boolean }).canResolve));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load listing reports.");
    } finally { setLoading(false); }
  };

  useEffect(() => { void load(filter); }, [filter]);

  const setStatus = async (report: ListingReport, status: ListingReportStatus) => {
    setBusyId(report.id); setError("");
    try {
      const response = await fetcher(`/api/staff/directory/reports/${encodeURIComponent(report.id)}`, { method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((body as { error?: string }).error || "Unable to update the report.");
      await load(filter);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update the report.");
    } finally { setBusyId(""); }
  };

  const reasonLabel = (report: ListingReport) => report.reason === "dead_end" ? "Dead end on a referral" : report.reason ? PROBLEM_REASON_LABELS[report.reason].en : "Not stated";

  return (
    <Card as="section" aria-labelledby="listing-reports-title" data-listing-reports>
      <div className="zs-card__row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <h2 id="listing-reports-title" className="zs-card__title"><Flag size={18} aria-hidden="true" /> Listing problem reports</h2>
        <div role="group" aria-label="Filter reports" className="zs-chip-row">
          {(["open", "resolved", "all"] as Filter[]).map((item) => <button key={item} type="button" className="zs-chip" aria-pressed={filter === item} onClick={() => setFilter(item)}>{item === "open" ? "Open" : item === "resolved" ? "Resolved" : "All"}</button>)}
        </div>
      </div>
      <p className="zs-field__hint">Anonymous reports from the public directory and dead ends recorded on handoffs. Check the listing against its source, update the research batch, then mark the report resolved.{canResolve ? "" : " Your role can read this queue; a directory steward or administrator resolves reports."}</p>
      {error && <p role="alert" className="zs-notice zs-notice--error">{error}</p>}
      {loading ? <StatePanel kind="loading" title="Loading listing reports…" /> : reports.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr><th scope="col">Received</th><th scope="col">Listing</th><th scope="col">Problem</th><th scope="col">Note</th><th scope="col">Status</th>{canResolve && <th scope="col"><span className="zs-sr-only">Action</span></th>}</tr></thead>
            <tbody>
              {reports.map((report) => (
                <tr key={report.id} data-report-id={report.id}>
                  <td>{new Date(report.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</td>
                  <td>{report.listingName ?? "Unknown listing"}{report.listingId ? <span className="block font-mono text-xs">{report.listingId}</span> : null}</td>
                  <td>{reasonLabel(report)}{report.source === "handoff_dead_end" ? <span className="block text-xs">From a handoff</span> : null}</td>
                  <td>{report.note ?? "—"}</td>
                  <td><Badge tone={report.status === "open" ? "warning" : "success"}>{report.status === "open" ? "Open" : "Resolved"}</Badge></td>
                  {canResolve && <td>{report.status === "open"
                    ? <Button size="sm" disabled={busyId === report.id} onClick={() => void setStatus(report, "resolved")}>Mark resolved</Button>
                    : <Button tone="ghost" size="sm" disabled={busyId === report.id} onClick={() => void setStatus(report, "open")}>Reopen</Button>}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <StatePanel kind="empty" title={filter === "open" ? "No open listing reports." : "No listing reports here."} />}
    </Card>
  );
}
