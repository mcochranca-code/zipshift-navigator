import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { Download, ShieldCheck } from "lucide-react";

/**
 * Second-approver exports (staff workflow spec §6). Row-level exports run only
 * after someone else, an administrator, approves the request. An approval is
 * single-use, belongs to the person who asked, and lasts 24 hours.
 */

type ExportType = "case-report-csv" | "research-study-csv" | "pathway-audit-csv";

type ExportRequest = {
  id: string;
  exportType: ExportType;
  scopeType: "agency" | "study";
  scopeId: string;
  reason: string | null;
  status: "pending" | "approved" | "denied" | "used" | "expired";
  mine: boolean;
  requestedAt: number;
  decidedAt: number | null;
};

type RequestsResponse = { requests: ExportRequest[]; canApprove: boolean; agencies: Array<{ id: string; name: string }> };

const STATUS_LABELS: Record<ExportRequest["status"], string> = {
  pending: "Waiting for a second approver",
  approved: "Approved · ready to download once",
  denied: "Denied",
  used: "Downloaded",
  expired: "Expired",
};

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { throw new Error("The server returned an unexpected response."); }
  if (!response.ok) throw new Error((body as { error?: string } | null)?.error || "Request failed.");
  return body as T;
}

export default function ExportApprovalPanel({ exportType, scopeId, title }: { exportType: ExportType; scopeId?: string; title?: string }) {
  const reasonId = useId();
  const agencyId = useId();
  const [data, setData] = useState<RequestsResponse | null>(null);
  const [reason, setReason] = useState("");
  const [agency, setAgency] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isCase = exportType === "case-report-csv";

  const load = useCallback(async () => {
    try {
      setData(await readJson<RequestsResponse>(await fetch("/api/exports/requests", { credentials: "include" })));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load export requests.");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (isCase && !agency && data?.agencies.length) setAgency(data.agencies[0].id); }, [agency, data, isCase]);

  const scope = isCase ? agency.trim() : scopeId || "";
  const visible = (data?.requests || []).filter((item) => item.exportType === exportType && (isCase || item.scopeId === scope));
  const mine = visible.filter((item) => item.mine);
  const toDecide = data?.canApprove ? visible.filter((item) => !item.mine && item.status === "pending") : [];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(null); setMessage(null);
    try {
      await readJson(await fetch("/api/exports/requests", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ exportType, reason, ...(isCase ? { agencyId: scope } : { studyId: scope }) }) }));
      setReason("");
      setMessage("Request sent. An administrator other than you must approve it before you can download.");
      await load();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Unable to request the export.");
    } finally { setBusy(false); }
  };

  const decide = async (item: ExportRequest, decision: "approve" | "deny") => {
    setBusy(true); setError(null); setMessage(null);
    try {
      await readJson(await fetch(`/api/admin/export-requests/${item.id}/${decision}`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: "{}" }));
      setMessage(decision === "approve" ? "Export approved." : "Export denied.");
      await load();
    } catch (decideError) {
      setError(decideError instanceof Error ? decideError.message : "Unable to record the decision.");
    } finally { setBusy(false); }
  };

  const download = async (item: ExportRequest) => {
    setBusy(true); setError(null); setMessage(null);
    const url = isCase
      ? `/api/staff/reports/export?approval=${encodeURIComponent(item.id)}&agencyId=${encodeURIComponent(item.scopeId)}`
      : exportType === "pathway-audit-csv"
        ? `/api/research/studies/${encodeURIComponent(item.scopeId)}/pathway-audits.csv?approval=${encodeURIComponent(item.id)}`
        : `/api/research/studies/${encodeURIComponent(item.scopeId)}/export.csv?approval=${encodeURIComponent(item.id)}`;
    try {
      const response = await fetch(url, { credentials: "include" });
      if (!response.ok) await readJson(response);
      const blob = await response.blob();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = isCase ? "zipshift-case-report.csv" : exportType === "pathway-audit-csv" ? "zipshift-pathway-audit-task-events.csv" : "zipshift-research-deidentified.csv";
      link.click();
      URL.revokeObjectURL(link.href);
      setMessage("Downloaded. This approval is now used.");
      await load();
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "Unable to download the export.");
    } finally { setBusy(false); }
  };

  return <section className="basis-full rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6" aria-label={title || (isCase ? "Case export requests" : "Study export requests")}>
    <div className="flex items-center gap-2"><ShieldCheck size={18} className="text-[var(--zs-theme-primary-strong)]" aria-hidden="true" /><h3 className="text-lg font-black">{title || (isCase ? "Identified case export" : "Study export")}</h3></div>
    <p className="mt-1 text-sm text-[var(--zs-theme-muted)]">{isCase ? "One agency's cases at a time." : "Pseudonymous records for this study."} A second person, an administrator, must approve each export. An approval works once, for you only, for 24 hours. Every request, approval and download is logged.</p>
    {error && <p role="alert" className="mt-4 rounded-lg border border-[color-mix(in_srgb,var(--zs-color-danger)_35%,transparent)] bg-[var(--zs-color-danger-soft)] px-3 py-2 text-sm text-[var(--zs-color-danger-text)]">{error}</p>}
    {message && <p role="status" className="mt-4 rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-primary-soft)] px-3 py-2 text-sm text-[var(--zs-theme-primary-strong)]">{message}</p>}
    <form onSubmit={submit} className="mt-4 grid gap-3 md:grid-cols-[1fr_2fr_auto] md:items-end">
      {isCase ? <label htmlFor={agencyId} className="text-sm font-bold text-[var(--zs-theme-text)]">Agency
        {data?.agencies.length
          ? <select id={agencyId} value={agency} onChange={(event) => setAgency(event.target.value)} className="mt-1.5 w-full rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] px-3 py-2.5">{data.agencies.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
          : <input id={agencyId} value={agency} onChange={(event) => setAgency(event.target.value)} required className="mt-1.5 w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5" placeholder="Agency ID" />}
      </label> : <p className="text-sm text-[var(--zs-theme-muted)]">{scope ? "Selected study" : "Choose a study first."}</p>}
      <label htmlFor={reasonId} className="text-sm font-bold text-[var(--zs-theme-text)]">Reason (no names or numbers)
        <input id={reasonId} value={reason} onChange={(event) => setReason(event.target.value)} required minLength={10} maxLength={500} className="mt-1.5 w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5" placeholder="e.g. Quarterly agency reconciliation" />
      </label>
      <button type="submit" disabled={busy || !scope} className="rounded-lg bg-brand px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60">Request export</button>
    </form>
    {mine.length > 0 && <div className="mt-5"><h4 className="text-sm font-black text-[var(--zs-theme-text)]">Your requests</h4><ul className="mt-2 divide-y divide-[var(--zs-color-border)]">{mine.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm"><span>{new Date(item.requestedAt).toLocaleString()} · {STATUS_LABELS[item.status]}</span>{item.status === "approved" && <button type="button" disabled={busy} onClick={() => void download(item)} className="inline-flex items-center gap-1 rounded-lg border border-brand px-3 py-1.5 text-xs font-bold text-[var(--zs-theme-primary-strong)]"><Download size={14} aria-hidden="true" />Download CSV</button>}</li>)}</ul></div>}
    {toDecide.length > 0 && <div className="mt-5"><h4 className="text-sm font-black text-[var(--zs-theme-text)]">Waiting for your approval</h4><ul className="mt-2 divide-y divide-[var(--zs-color-border)]">{toDecide.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm"><span>{item.reason}</span><span className="flex gap-2"><button type="button" disabled={busy} onClick={() => void decide(item, "approve")} className="rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-white">Approve</button><button type="button" disabled={busy} onClick={() => void decide(item, "deny")} className="rounded-lg border border-[var(--zs-color-border)] px-3 py-1.5 text-xs font-bold text-[var(--zs-theme-text)]">Deny</button></span></li>)}</ul></div>}
  </section>;
}
