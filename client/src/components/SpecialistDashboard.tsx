import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, ClipboardSignature, RefreshCw } from "lucide-react";
import { Badge, Button, Card, List, ListRow, SectionHeader, StatePanel } from "./kit/Kit";
import { StaffPageHeader } from "./staff/StaffKit";
import type { AppRoute, RouteFocus } from "../lib/routes";

/**
 * Handoffs, one list: everything coming in to this team or agency and
 * everything it sent that is still open, plus documents waiting for a
 * signature. Each row opens the case in care coordination on that record.
 */
type Team = "intake_specialist" | "medical_specialist" | "peer_support_specialist" | "sud_specialist" | "behavioral_health_specialist" | "residential_care_specialist" | "care_coordinator";
type DashboardData = {
  team: Team;
  summary: { activeCases: number; pendingHandoffs: number; unsignedDocuments: number };
  pendingHandoffs: Array<{ id: string; caseId: string; caseNumber: string; clientName: string; serviceCategory: string; priority: string; fromTeam: string; toTeam: string; note: string; createdAt: number }>;
  unsignedDocuments: Array<{ id: string; caseId: string; caseNumber: string; clientName: string; serviceCategory: string; priority: string; title: string; documentType: string; requiredRole: string | null; updatedAt: number }>;
};
type AgencyHandoff = { id: string; source: "handoff" | "care_team"; caseNumber: string; serviceCategory: string | null; priority: string; status: string; stateLabel?: string; fromAgencyName?: string | null; toAgencyName?: string | null; fromTeam?: string; toTeam?: string | null; createdAt: number };

export type HandoffRow = { key: string; id: string; direction: "in" | "out"; caseNumber: string; who: string; detail: string; status: string; priority: string; createdAt: number };

const teams: Array<{ id: Team; label: string }> = [
  { id: "intake_specialist", label: "Intake specialist" },
  { id: "medical_specialist", label: "Medi-Cal / medical" },
  { id: "peer_support_specialist", label: "Peer support" },
  { id: "sud_specialist", label: "SUD services" },
  { id: "behavioral_health_specialist", label: "Behavioral health" },
  { id: "residential_care_specialist", label: "Residential care" },
  { id: "care_coordinator", label: "Care coordinator" },
];
const teamLabel = (value: string | null | undefined) => teams.find((team) => team.id === value)?.label || (value ? value.replaceAll("_", " ") : "Another team");
const formatDate = (value: number) => new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

async function getJson<T>(url: string): Promise<T | null> {
  const response = await fetch(url, { credentials: "include" });
  if (!response.ok) return null;
  try { return (await response.json()) as T; } catch { return null; }
}

/** Merges the care-team queue and the agency handoff lists into one list, newest waiting first. */
export function mergeHandoffs(dashboard: DashboardData | null, incoming: AgencyHandoff[], outgoing: AgencyHandoff[]): HandoffRow[] {
  const rows: HandoffRow[] = [];
  const seen = new Set<string>();
  const push = (row: HandoffRow) => { if (seen.has(row.key)) return; seen.add(row.key); rows.push(row); };
  for (const h of dashboard?.pendingHandoffs ?? []) push({ key: `in-${h.id}`, id: h.id, direction: "in", caseNumber: h.caseNumber, who: `From ${teamLabel(h.fromTeam)}`, detail: h.note || h.serviceCategory, status: "Waiting for you", priority: h.priority, createdAt: h.createdAt });
  for (const h of incoming) push({ key: `in-${h.id}`, id: h.id, direction: "in", caseNumber: h.caseNumber, who: `From ${h.fromAgencyName || teamLabel(h.fromTeam)}`, detail: h.serviceCategory || "", status: h.stateLabel || h.status, priority: h.priority, createdAt: h.createdAt });
  for (const h of outgoing) push({ key: `out-${h.id}`, id: h.id, direction: "out", caseNumber: h.caseNumber, who: `To ${h.toAgencyName || teamLabel(h.toTeam)}`, detail: h.serviceCategory || "", status: h.stateLabel || h.status, priority: h.priority, createdAt: h.createdAt });
  const rank: Record<string, number> = { urgent: 0, high: 1, standard: 2, low: 3 };
  return rows.sort((a, b) => (rank[a.priority] ?? 2) - (rank[b.priority] ?? 2) || a.createdAt - b.createdAt);
}

type Filter = "all" | "in" | "out";

export default function SpecialistDashboard({ onBack, onOpenPortal, onOpenRoute, focus }: { onBack: () => void; onOpenPortal: () => void; onOpenRoute?: (route: AppRoute) => void; focus?: RouteFocus }) {
  const [team, setTeam] = useState<Team>("care_coordinator");
  const [data, setData] = useState<DashboardData | null>(null);
  const [incoming, setIncoming] = useState<AgencyHandoff[]>([]);
  const [outgoing, setOutgoing] = useState<AgencyHandoff[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const focusRef = useRef<HTMLDivElement>(null);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const [dashboard, inc, out] = await Promise.all([
        getJson<DashboardData>(`/api/care-portal/dashboard?team=${team}`),
        getJson<{ handoffs?: AgencyHandoff[] }>("/api/staff/handoffs/incoming"),
        getJson<{ handoffs?: AgencyHandoff[] }>("/api/staff/handoffs/outgoing"),
      ]);
      if (!dashboard && !inc && !out) throw new Error("Sign in with a care-team account to see handoffs.");
      setData(dashboard);
      setIncoming(inc?.handoffs ?? []);
      setOutgoing(out?.handoffs ?? []);
      setLastUpdated(new Date());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Handoffs could not load.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, [team]);
  useEffect(() => { const timer = window.setInterval(() => void load(), 60000); return () => window.clearInterval(timer); }, [team]);
  useEffect(() => { if (focus === "handoffs" && !loading) focusRef.current?.querySelector("h2")?.focus?.(); }, [focus, loading]);

  const rows = useMemo(() => mergeHandoffs(data, incoming, outgoing), [data, incoming, outgoing]);
  const visible = rows.filter((row) => filter === "all" || row.direction === filter);
  const counts = { all: rows.length, in: rows.filter((row) => row.direction === "in").length, out: rows.filter((row) => row.direction === "out").length };
  const open = (focusOn: RouteFocus, caseNumber: string, extra: { handoffId?: string; documentId?: string }) => onOpenRoute ? onOpenRoute({ screen: "care-coordination", params: { caseNumber, focus: focusOn, ...extra } }) : onOpenPortal();
  const unsigned = data?.unsignedDocuments ?? [];

  return (
    <div className="zs-stack" aria-labelledby="specialist-dashboard-title">
      <StaffPageHeader
        id="specialist-dashboard-title"
        eyebrow="Stage 3 · Referral and handoff"
        title="Handoffs, in and out"
        subtitle="One list of every handoff waiting on your team and every one you sent that is still open. Tap a row to open the case."
        actions={<>
          <Button tone="ghost" size="sm" onClick={onBack}>Back</Button>
          <Button tone="secondary" size="sm" onClick={() => void load()}><RefreshCw size={16} aria-hidden="true" /> Refresh</Button>
        </>}
      />

      <Card tone="flat">
        <div className="zs-card__row" style={{ flexWrap: "wrap", gap: 12 }}>
          <label className="zs-field" style={{ flex: "1 1 220px" }}>Team queue
            <select value={team} onChange={(event) => setTeam(event.target.value as Team)} aria-label="Choose the team queue">{teams.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select>
          </label>
          <div className="zs-segmented" role="group" aria-label="Show handoffs">
            {(["all", "in", "out"] as const).map((value) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{value === "all" ? `All (${counts.all})` : value === "in" ? `Incoming (${counts.in})` : `Outgoing (${counts.out})`}</button>)}
          </div>
        </div>
        {lastUpdated ? <p className="zs-field__hint" style={{ marginTop: 8 }}>Checked {lastUpdated.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. Refreshes every minute.</p> : null}
      </Card>

      {error ? <StatePanel kind="error" title="Handoffs could not load" body={error} action={<Button tone="secondary" onClick={() => void load()}>Try again</Button>} /> : null}

      <div ref={focusRef} data-deep-linked={focus === "handoffs" || undefined}>
        <Card aria-labelledby="handoff-list-title">
          <SectionHeader id="handoff-list-title" title="Pending warm handoffs" />
          {loading && !rows.length ? <StatePanel kind="loading" title="Loading handoffs…" /> : visible.length ? (
            <List>
              {visible.map((row) => (
                <li key={row.key}>
                  <ListRow
                    data-handoff-direction={row.direction}
                    icon={row.direction === "in" ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}
                    title={<>{row.caseNumber} · {row.who}</>}
                    subtitle={`${row.detail ? `${row.detail} · ` : ""}${formatDate(row.createdAt)}`}
                    meta={<>{row.priority === "urgent" || row.priority === "high" ? <Badge tone="danger">{row.priority}</Badge> : null} <Badge tone={row.direction === "in" ? "warning" : "neutral"}>{row.status}</Badge></>}
                    chevron
                    ariaLabel={`${row.direction === "in" ? "Incoming" : "Outgoing"} handoff ${row.caseNumber}, ${row.who}, ${row.status}`}
                    onClick={() => open("handoffs", row.caseNumber, { handoffId: row.id })}
                  />
                </li>
              ))}
            </List>
          ) : <StatePanel kind="empty" title={filter === "out" ? "Nothing sent is still open" : "No pending handoffs"} body="New handoffs show up here on their own." />}
        </Card>
      </div>

      <Card aria-labelledby="unsigned-title">
        <SectionHeader id="unsigned-title" title="Unsigned documents" />
        {loading && !data ? <StatePanel kind="loading" title="Loading documents…" /> : unsigned.length ? (
          <List>
            {unsigned.map((document) => (
              <li key={document.id}>
                <ListRow icon={<ClipboardSignature size={18} />} title={`${document.caseNumber} · ${document.title}`} subtitle={`${document.clientName} · waiting since ${formatDate(document.updatedAt)}`} action={<Badge tone="warning">Sign</Badge>} chevron onClick={() => open("documents", document.caseNumber, { documentId: document.id })} />
              </li>
            ))}
          </List>
        ) : <StatePanel kind="empty" title="No documents to sign" body="Documents your team needs to sign show up here." />}
      </Card>
    </div>
  );
}
