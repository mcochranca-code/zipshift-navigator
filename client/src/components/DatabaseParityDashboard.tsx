import React, { useEffect, useState } from "react";
import { Activity, Database, RefreshCw, TriangleAlert } from "lucide-react";

type Parity = {
  mode: string;
  configured: { cockroach: boolean; legacy: boolean };
  windowStartedAt: string;
  totals: { shadowQueries: number; matches: number; mismatches: number; errors: number };
  lastMismatch?: { fingerprint: string; operation: string; observedAt: string };
  lastError?: { target: string; operation: string; observedAt: string };
};
type Health = Record<string, { configured: boolean; ok: boolean; latencyMs?: number; error?: string }>;

async function json<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: "include" });
  const body = await response.json();
  if (!response.ok) throw new Error(body?.error || "Unable to load database monitoring.");
  return body as T;
}

function Status({ ok, configured }: { ok: boolean; configured: boolean }) {
  if (!configured) return <span className="rounded-full bg-[var(--zs-theme-surface-muted)] px-2 py-1 text-xs font-bold text-[var(--zs-theme-muted)]">Not configured</span>;
  return <span className={`rounded-full px-2 py-1 text-xs font-bold ${ok ? "bg-[var(--zs-color-success-soft)] text-[var(--zs-color-success-text)]" : "bg-[var(--zs-color-danger-soft)] text-[var(--zs-color-danger-text)]"}`}>{ok ? "Healthy" : "Unavailable"}</span>;
}

export default function DatabaseParityDashboard() {
  const [parity, setParity] = useState<Parity | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [message, setMessage] = useState("");
  const load = async () => {
    try {
      const [parityData, healthData] = await Promise.all([
        json<{ parity: Parity }>("/api/admin/database-parity"),
        json<{ health: Health }>("/api/admin/database-health"),
      ]);
      setParity(parityData.parity); setHealth(healthData.health); setMessage("");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to load monitoring data."); }
  };
  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 30_000); return () => window.clearInterval(timer); }, []);
  const totals = parity?.totals;
  const matchRate = totals && totals.shadowQueries ? Math.round((totals.matches / totals.shadowQueries) * 100) : null;
  return <section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6 shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-[.16em] text-[var(--zs-theme-primary-strong)]">Reliability operations</p><h2 className="mt-1 text-xl font-black">Database parity monitor</h2><p className="mt-1 max-w-3xl text-sm leading-6 text-[var(--zs-theme-muted)]">Aggregate shadow-read metrics only. Row contents, query parameters, credentials, and protected document metadata are intentionally excluded.</p></div><button type="button" onClick={() => void load()} className="inline-flex items-center gap-2 rounded-lg border border-[var(--zs-color-border)] px-3 py-2 text-xs font-bold hover:bg-[var(--zs-theme-surface-muted)]"><RefreshCw size={14} />Refresh</button></div>
    {message && <p className="mt-4 rounded-lg bg-[var(--zs-color-danger-soft)] px-3 py-2 text-sm font-semibold text-[var(--zs-color-danger-text)]">{message}</p>}
    <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <div className="rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface-muted)] p-4"><div className="flex items-center justify-between text-[var(--zs-theme-muted)]"><span className="text-xs font-bold uppercase">Mode</span><Database size={16} /></div><strong className="mt-2 block text-lg">{parity?.mode || "Loading…"}</strong></div>
      <div className="rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface-muted)] p-4"><div className="flex items-center justify-between text-[var(--zs-theme-muted)]"><span className="text-xs font-bold uppercase">Shadow matches</span><Activity size={16} /></div><strong className="mt-2 block text-lg">{matchRate === null ? "—" : `${matchRate}%`}</strong><span className="text-xs text-[var(--zs-theme-muted)]">{totals?.shadowQueries || 0} sampled queries</span></div>
      <div className="rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface-muted)] p-4"><div className="flex items-center justify-between text-[var(--zs-theme-muted)]"><span className="text-xs font-bold uppercase">Mismatches</span><TriangleAlert size={16} /></div><strong className="mt-2 block text-lg">{totals?.mismatches ?? "—"}</strong><span className="text-xs text-[var(--zs-theme-muted)]">Errors: {totals?.errors ?? "—"}</span></div>
      <div className="rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface-muted)] p-4"><span className="text-xs font-bold uppercase text-[var(--zs-theme-muted)]">Window started</span><strong className="mt-2 block text-sm">{parity?.windowStartedAt ? new Date(parity.windowStartedAt).toLocaleString() : "—"}</strong></div>
    </div>
    <div className="mt-5 grid gap-3 sm:grid-cols-2"><div className="rounded-lg border border-[var(--zs-color-border)] p-4"><div className="flex items-center justify-between"><strong className="text-sm">CockroachDB</strong><Status ok={health?.cockroach?.ok || false} configured={parity?.configured.cockroach || false} /></div><p className="mt-2 text-xs text-[var(--zs-theme-muted)]">Latency: {health?.cockroach?.latencyMs === undefined ? "—" : `${health.cockroach.latencyMs} ms`}</p></div><div className="rounded-lg border border-[var(--zs-color-border)] p-4"><div className="flex items-center justify-between"><strong className="text-sm">Legacy MySQL backup</strong><Status ok={health?.legacy?.ok || false} configured={parity?.configured.legacy || false} /></div><p className="mt-2 text-xs text-[var(--zs-theme-muted)]">Latency: {health?.legacy?.latencyMs === undefined ? "—" : `${health.legacy.latencyMs} ms`}</p></div></div>
    {parity?.lastMismatch && <p className="mt-4 text-xs text-[var(--zs-color-warning-text)]">Last mismatch fingerprint: <code>{parity.lastMismatch.fingerprint}</code> · {parity.lastMismatch.operation}</p>}
  </section>;
}
