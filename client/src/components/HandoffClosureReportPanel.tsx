import { useEffect, useState } from "react";
import { Download, Info } from "lucide-react";
import { CE_CLOSURE_LABELS, HUD_REFERRAL_RESULTS, PROVISIONAL_CODE_SHORT } from "../../../shared/handoffs";
import type { HandoffClosureReport, OutcomeCell } from "../../../server/handoffReports";
import type { SuppressedCount } from "../../../shared/smallCells";

type ReportResponse = { scope: "agency" | "program"; report: HandoffClosureReport; methodology: string };

function Count({ cell, min }: { cell: SuppressedCount; min: number }) {
  if (cell.suppressed) return <span title={`Suppressed: fewer than ${min}`}><span aria-hidden="true">&lt;{min}</span><span className="zs-sr-only">fewer than {min}, suppressed</span></span>;
  return <>{cell.value ?? 0}</>;
}

const OUTCOME_LABELS: Record<OutcomeCell, string> = {
  service_begun: CE_CLOSURE_LABELS.service_begun,
  declined_by_provider: CE_CLOSURE_LABELS.declined_by_provider,
  declined_by_client: CE_CLOSURE_LABELS.declined_by_client,
  not_completed: CE_CLOSURE_LABELS.not_completed,
  withdrawn_by_sender: CE_CLOSURE_LABELS.withdrawn_by_sender,
  lost_contact: CE_CLOSURE_LABELS.lost_contact,
  still_open: "Not closed yet",
};

function monthsAgo(count: number) {
  const date = new Date();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - count);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * CE/HMIS closure-code aggregate shaped for a Stanislaus CSA (CA-510)
 * data-sharing comparison (addendum M-2). Aggregate counts only, suppressed,
 * labelled provisional. The HHAP figure is shown as context, never as a rate.
 */
export default function HandoffClosureReportPanel({ fetcher = fetch }: { fetcher?: typeof fetch }) {
  const [from, setFrom] = useState(monthsAgo(11));
  const [to, setTo] = useState(monthsAgo(0));
  const [data, setData] = useState<ReportResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const query = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

  useEffect(() => {
    let active = true;
    setLoading(true); setError("");
    fetcher(`/api/research/handoff-closure?${query}`, { credentials: "include" })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error((body as { error?: string }).error || "Unable to load the closure-code report.");
        return body as ReportResponse;
      })
      .then((body) => { if (active) setData(body); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : "Unable to load the closure-code report."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [query, fetcher]);

  const report = data?.report;
  const min = report?.minimumCellSize ?? 11;
  return <section aria-labelledby="handoff-closure-title" className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="handoff-closure-title" className="text-lg font-black">Referral closure codes (CA-510 comparison shape)</h2>
        <p className="mt-1 max-w-3xl text-sm text-[var(--zs-theme-muted)]">Handoffs sent in the period, counted by CE/HMIS stage and closure code. Descriptive counts from an informatics-based intervention strategy that supports navigators; not a claim about access.</p>
        <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-[var(--zs-color-warning-soft)] px-2 py-1 text-xs font-bold text-[var(--zs-color-warning-text)]" title={report?.provisionalNote}>{PROVISIONAL_CODE_SHORT}<span className="zs-sr-only">: {report?.provisionalNote}</span></p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs font-bold text-[var(--zs-theme-muted)]">From<input type="month" value={from} onChange={(event) => setFrom(event.target.value)} className="mt-1 block rounded-lg border border-[var(--zs-color-border-strong)] px-2 py-1.5 text-sm" /></label>
        <label className="text-xs font-bold text-[var(--zs-theme-muted)]">To<input type="month" value={to} onChange={(event) => setTo(event.target.value)} className="mt-1 block rounded-lg border border-[var(--zs-color-border-strong)] px-2 py-1.5 text-sm" /></label>
        <a href={`/api/research/handoff-closure.csv?${query}`} className="inline-flex items-center gap-2 rounded-lg border border-[var(--zs-color-border-strong)] px-4 py-2 text-sm font-bold text-[var(--zs-theme-text)]" download><Download size={15} aria-hidden="true" /> Aggregate CSV</a>
      </div>
    </div>
    {error && <p role="alert" className="mt-4 rounded-lg border border-[color-mix(in_srgb,var(--zs-color-danger)_35%,transparent)] bg-[var(--zs-color-danger-soft)] p-3 text-sm font-semibold text-[var(--zs-color-danger-text)]">{error}</p>}
    {loading && !report && <p className="mt-4 text-sm text-[var(--zs-theme-muted)]" role="status">Loading closure codes…</p>}
    {report && <div className="mt-5 grid gap-5 lg:grid-cols-3">
      <div>
        <h3 className="text-sm font-black uppercase tracking-wide text-[var(--zs-theme-muted)]">CE stages</h3>
        <dl className="mt-2 space-y-1 text-sm">
          <div className="flex justify-between gap-3"><dt>{CE_CLOSURE_LABELS.referral_sent}</dt><dd className="font-bold"><Count cell={report.funnel.referralSent} min={min} /></dd></div>
          <div className="flex justify-between gap-3"><dt>{CE_CLOSURE_LABELS.referral_accepted}</dt><dd className="font-bold"><Count cell={report.funnel.referralAccepted} min={min} /></dd></div>
          <div className="flex justify-between gap-3"><dt>{CE_CLOSURE_LABELS.service_begun}</dt><dd className="font-bold"><Count cell={report.funnel.serviceBegun} min={min} /></dd></div>
        </dl>
      </div>
      <div>
        <h3 className="text-sm font-black uppercase tracking-wide text-[var(--zs-theme-muted)]">Closure code</h3>
        <dl className="mt-2 space-y-1 text-sm">{(Object.keys(OUTCOME_LABELS) as OutcomeCell[]).map((cell) => <div key={cell} className="flex justify-between gap-3"><dt>{OUTCOME_LABELS[cell]}</dt><dd className="font-bold"><Count cell={report.outcomes[cell]} min={min} /></dd></div>)}</dl>
      </div>
      <div>
        <h3 className="text-sm font-black uppercase tracking-wide text-[var(--zs-theme-muted)]">HUD 4.20 referral result</h3>
        <dl className="mt-2 space-y-1 text-sm">{(Object.keys(HUD_REFERRAL_RESULTS) as Array<keyof typeof HUD_REFERRAL_RESULTS>).map((key) => <div key={key} className="flex justify-between gap-3"><dt>{HUD_REFERRAL_RESULTS[key]}</dt><dd className="font-bold"><Count cell={report.hudReferralResult[key]} min={min} /></dd></div>)}</dl>
      </div>
    </div>}
    {report && <aside aria-label="Context only" className="mt-5 flex gap-2 rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface-muted)] p-3 text-sm text-[var(--zs-theme-text)]">
      <Info size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
      <p><strong>{report.context.label}.</strong> {report.context.text}</p>
    </aside>}
    {data && <p className="mt-3 text-xs text-[var(--zs-theme-muted)]">{data.methodology}</p>}
  </section>;
}
