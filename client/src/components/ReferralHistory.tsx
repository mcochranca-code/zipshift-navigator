import { useEffect, useRef, useState } from "react";
import { ClipboardList, FileText, Share2 } from "lucide-react";
import { ACCESS_BARRIERS, ACCESS_BARRIER_LABELS, type AccessBarrier } from "../../../shared/accessOutcomes";
import { announce } from "../lib/a11y";
import { Badge, Button, Card, Notice, Page, StatePanel } from "./kit/Kit";

interface CaseRecord {
  id: string;
  caseNumber: string;
  clientName: string;
  serviceCategory: string;
  status: "new" | "in_progress" | "pending" | "completed" | "denied" | "closed";
  priority: "low" | "standard" | "high" | "urgent";
  createdAt: number;
  updatedAt: number;
  accessOutcome?: string | null;
}

interface TimelineEvent {
  eventType: string;
  note: string | null;
  createdAt: number;
}

type Lang = "en" | "es";

interface ReferralHistoryProps {
  onBack: () => void;
  language?: Lang;
  /** Deep link: open this case's timeline (from a notification). */
  focusCaseId?: string;
  focusCaseNumber?: string;
}

export const REFERRAL_HISTORY_COPY = {
  en: {
    intro: "Follow each request from sent to done.",
    summary: "Your referrals",
    total: "Total",
    completed: "Completed",
    loading: "Loading your referrals",
    emptyTitle: "No referrals yet",
    emptyBody: "When you send a request for help while signed in, it shows here.",
    loadError: "We could not load your referrals. Try again in a moment.",
    timelineError: "We could not load this timeline.",
    submitted: "Sent",
    showTimeline: "View status",
    hideTimeline: "Hide status",
    share: "Share summary",
    timelineTitle: "Status timeline",
    timelineLoading: "Loading the timeline…",
    shared: "Summary copied.",
    status: { new: "Sent", in_progress: "In progress", pending: "Waiting", completed: "Completed", denied: "Not accepted", closed: "Closed" },
    didYouGetHelp: "Did you get the help?",
    yes: "Yes, I got help",
    no: "No, not yet",
    whatBlocked: "What got in the way? Pick any.",
    pickOne: "Pick what got in the way, or choose Other.",
    send: "Send",
    sending: "Sending…",
    saveError: "Could not save your answer.",
    saved: "Thank you. Your answer was saved.",
    thanks: "Thanks. Your answer helps us fix what gets in the way.",
  },
  es: {
    intro: "Siga cada solicitud desde que se envía hasta que termina.",
    summary: "Sus referencias",
    total: "Total",
    completed: "Completadas",
    loading: "Cargando sus referencias",
    emptyTitle: "Todavía no tiene referencias",
    emptyBody: "Cuando pida ayuda con su sesión iniciada, aparecerá aquí.",
    loadError: "No pudimos cargar sus referencias. Intente de nuevo en un momento.",
    timelineError: "No pudimos cargar este historial.",
    submitted: "Enviada",
    showTimeline: "Ver estado",
    hideTimeline: "Ocultar estado",
    share: "Compartir resumen",
    timelineTitle: "Historial del estado",
    timelineLoading: "Cargando el historial…",
    shared: "Resumen copiado.",
    status: { new: "Enviada", in_progress: "En proceso", pending: "En espera", completed: "Completada", denied: "No aceptada", closed: "Cerrada" },
    didYouGetHelp: "¿Recibió la ayuda?",
    yes: "Sí, recibí ayuda",
    no: "No, todavía no",
    whatBlocked: "¿Qué se lo impidió? Elija todas las que apliquen.",
    pickOne: "Elija qué se lo impidió, o elija Otro.",
    send: "Enviar",
    sending: "Enviando…",
    saveError: "No pudimos guardar su respuesta.",
    saved: "Gracias. Guardamos su respuesta.",
    thanks: "Gracias. Su respuesta nos ayuda a quitar obstáculos.",
  },
};

const STATUS_TONE: Record<CaseRecord["status"], "success" | "warning" | "danger" | "neutral" | undefined> = { new: undefined, in_progress: undefined, pending: "warning", completed: "success", denied: "danger", closed: "neutral" };

function eventLabel(eventType: string) {
  return eventType.replaceAll("_", " ").toLowerCase().replace(/^\w/, (letter) => letter.toUpperCase());
}

/**
 * "Did you get the help?" — lets a client close the loop themselves (AOR
 * outcome capture, mockup step 11). Matters most for people without a phone.
 */
export function OutcomeSelfReport({ caseId, onDone, fetcher = fetch, language = "en" }: { caseId: string; onDone: () => void; fetcher?: typeof fetch; language?: Lang }) {
  const copy = REFERRAL_HISTORY_COPY[language];
  const [answer, setAnswer] = useState<"connected" | "not_connected" | null>(null);
  const [barriers, setBarriers] = useState<AccessBarrier[]>([]);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const submit = async (outcome: "connected" | "not_connected", chosen: AccessBarrier[]) => {
    if (outcome === "not_connected" && chosen.length === 0) { setError(copy.pickOne); return; }
    setSending(true); setError("");
    try {
      const response = await fetcher(`/api/cases/${caseId}/outcome`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ outcome, barriers: chosen }) });
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(body.error || copy.saveError);
      announce(copy.saved);
      onDone();
    } catch (err) { setError(err instanceof Error ? err.message : copy.saveError); }
    finally { setSending(false); }
  };
  const groupId = `self-report-${caseId}`;
  return (
    <section aria-labelledby={groupId} className="zs-card zs-card--flat" style={{ marginTop: 12, background: "var(--zs-color-warning-soft)" }}>
      <h3 id={groupId} className="zs-card__title" style={{ fontSize: 15 }}>{copy.didYouGetHelp}</h3>
      <div className="zs-card__actions">
        <button type="button" className="zs-btn zs-btn--success zs-btn--sm" disabled={sending} onClick={() => { setAnswer("connected"); void submit("connected", []); }}>{copy.yes}</button>
        <button type="button" className="zs-btn zs-btn--secondary zs-btn--sm" aria-pressed={answer === "not_connected"} disabled={sending} onClick={() => setAnswer("not_connected")}>{copy.no}</button>
      </div>
      {answer === "not_connected" && (
        <fieldset style={{ border: 0, padding: 0, margin: "12px 0 0", minWidth: 0 }}>
          <legend className="zs-field">{copy.whatBlocked}</legend>
          <div className="zs-chip-row" style={{ marginTop: 8, marginBottom: 8 }}>
            {ACCESS_BARRIERS.map((barrier) => (
              <label key={barrier} className="zs-chip" style={{ display: "inline-flex", alignItems: "center", gap: 6 }} data-checked={barriers.includes(barrier) || undefined}>
                <input type="checkbox" checked={barriers.includes(barrier)} onChange={() => setBarriers((current) => current.includes(barrier) ? current.filter((item) => item !== barrier) : [...current, barrier])} />
                {ACCESS_BARRIER_LABELS[barrier][language]}
              </label>
            ))}
          </div>
          <Button size="sm" disabled={sending} onClick={() => void submit("not_connected", barriers)}>{sending ? copy.sending : copy.send}</Button>
        </fieldset>
      )}
      {error && <p role="alert" className="zs-notice zs-notice--error" style={{ marginTop: 8 }}>{error}</p>}
    </section>
  );
}

export default function ReferralHistory({ language = "en", focusCaseId, focusCaseNumber }: ReferralHistoryProps) {
  const copy = REFERRAL_HISTORY_COPY[language];
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [timeline, setTimeline] = useState<Record<string, TimelineEvent[]>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const focused = useRef(false);

  const loadTimeline = async (caseId: string, force = false) => {
    if (expanded === caseId && !force) { setExpanded(null); return; }
    setExpanded(caseId);
    if (timeline[caseId]) return;
    try {
      const response = await fetch(`/api/cases/${caseId}/events`, { credentials: "include" });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error || copy.timelineError);
      setTimeline((current) => ({ ...current, [caseId]: body.events || [] }));
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.timelineError);
    }
  };

  useEffect(() => {
    let active = true;
    fetch("/api/cases/mine", { credentials: "include" })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body?.error || copy.loadError);
        return body as { cases: CaseRecord[] };
      })
      .then((data) => { if (active) setCases(data.cases || []); })
      .catch(() => { if (active) setError(copy.loadError); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  // Deep link from a notification: open that referral's status timeline and bring it into view.
  useEffect(() => {
    if (focused.current || loading) return;
    const target = cases.find((record) => record.id === focusCaseId || (focusCaseNumber && record.caseNumber === focusCaseNumber));
    if (!target) return;
    focused.current = true;
    void loadTimeline(target.id, true);
    window.setTimeout(() => document.getElementById(`referral-${target.id}`)?.scrollIntoView?.({ block: "start" }), 0);
  }, [loading, cases, focusCaseId, focusCaseNumber]);

  const shareReferral = async (record: CaseRecord) => {
    const text = `ZipShift ${record.caseNumber}: ${record.serviceCategory}. ${copy.status[record.status]}.`;
    try {
      if (navigator.share) await navigator.share({ title: `ZipShift ${record.caseNumber}`, text });
      else { await navigator.clipboard.writeText(text); setNotice(copy.shared); }
    } catch {
      // The person may cancel the share sheet; nothing to show.
    }
  };

  const completedCount = cases.filter((record) => record.status === "completed").length;
  const dateFormat = (value: number) => new Date(value).toLocaleDateString(language === "es" ? "es-US" : "en-US", { month: "short", day: "numeric", year: "numeric" });

  return (
    <Page data-screen="referral-history">
      <p className="zs-page__intro">{copy.intro}</p>
      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}
      <Card tone="hero" aria-label={copy.summary}>
        <p className="zs-card__sub" style={{ marginTop: 0 }}>{copy.summary}</p>
        <div className="zs-grid-2" style={{ marginTop: 8 }}>
          <div className="zs-stat"><span className="zs-stat__label" style={{ color: "var(--zs-theme-on-hero-muted)" }}>{copy.total}</span><span className="zs-stat__value" style={{ color: "var(--zs-theme-on-hero)" }}>{cases.length}</span></div>
          <div className="zs-stat"><span className="zs-stat__label" style={{ color: "var(--zs-theme-on-hero-muted)" }}>{copy.completed}</span><span className="zs-stat__value" style={{ color: "var(--zs-theme-on-hero)" }}>{completedCount}</span></div>
        </div>
      </Card>
      {loading ? <StatePanel kind="loading" title={copy.loading} /> : cases.length === 0 ? (
        <StatePanel kind="empty" icon={<ClipboardList size={26} />} title={copy.emptyTitle} body={copy.emptyBody} />
      ) : (
        <div className="zs-stack zs-stagger">
          {cases.map((record) => (
            <article key={record.id} id={`referral-${record.id}`} className="zs-card zs-card--accent" data-case-id={record.id} data-deep-linked={(focusCaseId === record.id || focusCaseNumber === record.caseNumber) || undefined}>
              <div className="zs-card__row">
                <div>
                  <p className="zs-eyebrow">{record.caseNumber}</p>
                  <h2 className="zs-card__title" style={{ marginTop: 4 }}>{record.serviceCategory}</h2>
                  <p className="zs-card__sub">{copy.submitted} {dateFormat(record.createdAt)}</p>
                </div>
                <Badge tone={STATUS_TONE[record.status]}>{copy.status[record.status]}</Badge>
              </div>
              <div className="zs-card__actions">
                <Button tone="secondary" size="sm" aria-expanded={expanded === record.id} onClick={() => void loadTimeline(record.id)}><FileText size={16} aria-hidden="true" />{expanded === record.id ? copy.hideTimeline : copy.showTimeline}</Button>
                <Button tone="ghost" size="sm" onClick={() => void shareReferral(record)}><Share2 size={16} aria-hidden="true" />{copy.share}</Button>
              </div>
              {!record.accessOutcome && record.status !== "denied" && Date.now() - record.createdAt > 24 * 60 * 60 * 1000 && <OutcomeSelfReport language={language} caseId={record.id} onDone={() => setCases((current) => current.map((item) => item.id === record.id ? { ...item, accessOutcome: "reported" } : item))} />}
              {record.accessOutcome === "reported" && <p role="status" className="zs-notice zs-notice--success" style={{ marginTop: 12 }}>{copy.thanks}</p>}
              {expanded === record.id && (
                <section aria-label={copy.timelineTitle} style={{ marginTop: 14 }}>
                  {timeline[record.id]?.length ? (
                    <ol className="zs-timeline">
                      {timeline[record.id].map((event, index) => (
                        <li key={`${event.eventType}-${event.createdAt}-${index}`} data-current={index === timeline[record.id].length - 1 || undefined}>
                          <span className="zs-timeline__dot" aria-hidden="true" />
                          <div><span className="zs-timeline__title">{eventLabel(event.eventType)}</span><span className="zs-timeline__when">{new Date(event.createdAt).toLocaleString(language === "es" ? "es-US" : "en-US")}</span>{event.note && <span className="zs-timeline__when">{event.note}</span>}</div>
                        </li>
                      ))}
                    </ol>
                  ) : <p role="status" className="zs-card__sub">{copy.timelineLoading}</p>}
                </section>
              )}
            </article>
          ))}
        </div>
      )}
    </Page>
  );
}
