import { useEffect, useState } from "react";
import { ArrowRight, RefreshCw } from "lucide-react";
import { Badge, Button, Card, ListRow, List, SectionHeader, StatePanel } from "../kit/Kit";
import { StaffPageHeader } from "./StaffKit";
import { STAFF_STAGES, STAFF_STAGE_TITLES, staffNavGroups, workspaceRoute, type AppRoute, type NavContext, type StaffStageId } from "../../lib/routes";

/**
 * Staff home: one card per stage of a person's journey, with how many people
 * are waiting there and the one next action, linking to the real flow.
 * Counts come from the same endpoints the flows use; a stage the role cannot
 * open is left out (the server refuses those routes anyway).
 */
type Lang = "en" | "es";

type StageCounts = Partial<Record<StaffStageId, { count: number | null; attention?: number }>>;
type Snapshot = { counts: StageCounts; incoming: number | null; outgoing: number | null; overdue: number | null };

const COPY = {
  en: {
    eyebrow: "Staff home",
    title: "Where every person is right now",
    subtitle: "Work left to right. Each card shows how many people are waiting at that stage and the next thing to do.",
    refresh: "Refresh",
    loading: "Loading your stages…",
    error: "Some counts could not load. The links still open each flow.",
    unavailable: "—",
    waiting: { intake: "new requests waiting", screening: "forms waiting for consent or a signature", referral: "handoffs waiting (in and out)", followup: "follow-ups due", closure: "people ready for an outcome" },
    next: { intake: "Start a new intake", screening: "Collect consent", referral: "Review handoffs", followup: "Work through follow-ups", closure: "Record an outcome" },
    overdue: (n: number) => `${n} overdue`,
    more: "More tools",
    notYourStage: "Care staff handle this stage. Your role sees the count only.",
    handoffSplit: (i: number | null, o: number | null) => `${i ?? "—"} incoming · ${o ?? "—"} outgoing`,
  },
  es: {
    eyebrow: "Inicio del personal",
    title: "Dónde está cada persona ahora",
    subtitle: "Trabaje de izquierda a derecha. Cada tarjeta muestra cuántas personas esperan en esa etapa y lo siguiente que hay que hacer.",
    refresh: "Actualizar",
    loading: "Cargando sus etapas…",
    error: "Algunos números no cargaron. Los enlaces siguen abriendo cada paso.",
    unavailable: "—",
    waiting: { intake: "solicitudes nuevas", screening: "formularios esperando consentimiento o firma", referral: "traspasos pendientes (entrantes y salientes)", followup: "seguimientos pendientes", closure: "personas listas para un resultado" },
    next: { intake: "Empezar una admisión", screening: "Recoger consentimiento", referral: "Revisar traspasos", followup: "Hacer seguimientos", closure: "Registrar un resultado" },
    overdue: (n: number) => `${n} atrasados`,
    more: "Más herramientas",
    notYourStage: "El personal de atención se encarga de esta etapa. Su rol solo ve el número.",
    handoffSplit: (i: number | null, o: number | null) => `${i ?? "—"} entrantes · ${o ?? "—"} salientes`,
  },
};

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const response = await fetch(url, { credentials: "include" });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

type CaseLite = { status: string; accessOutcome?: string | null };

export async function loadStaffSnapshot(): Promise<Snapshot> {
  const [cases, dashboard, incoming, outgoing, work] = await Promise.all([
    getJson<{ cases?: CaseLite[] }>("/api/staff/cases"),
    getJson<{ summary?: { unsignedDocuments: number; pendingHandoffs: number } }>("/api/care-portal/dashboard?team=care_coordinator"),
    getJson<{ handoffs?: unknown[] }>("/api/staff/handoffs/incoming"),
    getJson<{ handoffs?: unknown[] }>("/api/staff/handoffs/outgoing"),
    getJson<{ items?: Array<{ overdue: boolean }> }>("/api/staff/work-items"),
  ]);
  const list = cases?.cases ?? null;
  const incomingCount = incoming?.handoffs ? incoming.handoffs.length : null;
  const outgoingCount = outgoing?.handoffs ? outgoing.handoffs.length : null;
  const overdue = work?.items ? work.items.filter((item) => item.overdue).length : null;
  return {
    incoming: incomingCount,
    outgoing: outgoingCount,
    overdue,
    counts: {
      intake: { count: list ? list.filter((item) => item.status === "new").length : null },
      screening: { count: dashboard?.summary ? dashboard.summary.unsignedDocuments : null },
      referral: { count: incomingCount === null && outgoingCount === null ? (dashboard?.summary?.pendingHandoffs ?? null) : (incomingCount ?? 0) + (outgoingCount ?? 0) },
      followup: { count: work?.items ? work.items.length : null, attention: overdue ?? undefined },
      closure: { count: list ? list.filter((item) => ["completed", "denied"].includes(item.status) && !item.accessOutcome).length : null },
    },
  };
}

/** Where each stage's next action goes. */
export function stageRoute(stage: StaffStageId, ctx: NavContext): AppRoute {
  switch (stage) {
    case "intake": return { screen: "staff-intake" };
    case "screening": return { screen: "care-coordination", params: { focus: "documents" } };
    case "referral": return { screen: "specialist-dashboard", params: { focus: "handoffs" } };
    case "followup": return { screen: "referrals-dispatch" };
    case "closure": return workspaceRoute(ctx, "cases", { focus: "outcome" });
  }
}

export default function StaffHome({ ctx, language, onOpenRoute, loader = loadStaffSnapshot }: { ctx: NavContext; language: Lang; onOpenRoute: (route: AppRoute) => void; loader?: () => Promise<Snapshot> }) {
  const t = COPY[language];
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const load = async () => { setLoading(true); setSnapshot(await loader()); setLoading(false); };
  useEffect(() => { void load(); }, []);

  const groups = staffNavGroups(ctx);
  // Every stage is shown so the whole journey reads left to right; a stage the
  // role cannot act on shows its count without an action (the menu hides it).
  const canAct = (stage: StaffStageId) => groups.some((group) => group.id === stage);
  const stages = groups.some((group) => (STAFF_STAGES as readonly string[]).includes(group.id)) ? [...STAFF_STAGES] : [];
  const tools = groups.find((group) => group.id === "staff-tools")?.items ?? [];
  const anyMissing = snapshot ? stages.some((stage) => canAct(stage) && snapshot.counts[stage]?.count === null) : false;

  return (
    <div className="zs-stack" data-staff-home>
      <StaffPageHeader id="staff-home-title" eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle} actions={<Button tone="secondary" size="sm" onClick={() => void load()} aria-label={t.refresh}><RefreshCw size={16} aria-hidden="true" /> {t.refresh}</Button>} />
      {loading && !snapshot ? <StatePanel kind="loading" title={t.loading} /> : null}
      {snapshot && anyMissing ? <p className="zs-notice zs-notice--warning" role="status">{t.error}</p> : null}
      <ol className="zs-stage-grid zs-stagger" aria-label={t.eyebrow}>
        {stages.map((stage) => {
          const info = STAFF_STAGE_TITLES[stage];
          const entry = snapshot?.counts[stage];
          const count = entry?.count;
          const attention = entry?.attention ?? 0;
          return (
            <li key={stage}>
              <Card className="zs-stage-card" data-stage={stage} data-attention={attention > 0 || undefined} aria-labelledby={`stage-${stage}-title`}>
                <div className="zs-card__row"><span className="zs-stage-card__step" aria-hidden="true">{info.step}</span><h2 id={`stage-${stage}-title`} className="zs-card__title">{info[language]}</h2></div>
                <p className="zs-stage-card__count" aria-live="polite">{loading && !snapshot ? "…" : count ?? t.unavailable}</p>
                <p className="zs-stage-card__label">{t.waiting[stage]}</p>
                {stage === "referral" && snapshot ? <p className="zs-stage-card__label">{t.handoffSplit(snapshot.incoming, snapshot.outgoing)}</p> : null}
                {attention > 0 ? <Badge tone="warning">{t.overdue(attention)}</Badge> : null}
                {canAct(stage)
                  ? <Button tone={count ? "primary" : "secondary"} block onClick={() => onOpenRoute(stageRoute(stage, ctx))} data-stage-action={stage}>{t.next[stage]} <ArrowRight size={16} aria-hidden="true" /></Button>
                  : <p className="zs-field__hint" data-stage-readonly={stage}>{t.notYourStage}</p>}
              </Card>
            </li>
          );
        })}
      </ol>
      {tools.length ? (
        <Card aria-labelledby="staff-tools-title">
          <SectionHeader id="staff-tools-title" title={t.more} />
          <List>
            {tools.map((tool) => <li key={tool.id}><ListRow title={tool.label[language]} chevron onClick={() => onOpenRoute(tool.route)} data-tool={tool.id} /></li>)}
          </List>
        </Card>
      ) : null}
    </div>
  );
}
