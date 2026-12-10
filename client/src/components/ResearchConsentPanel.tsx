import { useEffect, useState } from "react";
import { ClipboardCheck } from "lucide-react";
import { Badge, Button, Notice, StatePanel } from "./kit/Kit";

type Consent = { id: string; studyId: string; purpose: string; version: string; language: "en" | "es"; title: string; body: string; decision: "granted" | "declined" | "withdrawn" | null; decidedAt: number | null; withdrawnAt: number | null };
type Lang = "en" | "es";

export const RESEARCH_CONSENT_COPY = {
  en: {
    title: "Research consent",
    intro: "You can get services without joining a study. Read each one and choose.",
    loading: "Loading research consent",
    none: "There are no studies to review right now.",
    agree: "I agree to take part",
    decline: "Decline",
    withdraw: "Withdraw consent",
    granted: "You agreed", declined: "You declined", withdrawn: "Withdrawn", undecided: "Not decided",
    savedGranted: "Your research consent was saved.",
    savedWithdrawn: "Your research consent was withdrawn.",
    saved: "Your choice was saved.",
    loadError: "We could not load research consent.",
    saveError: "We could not save your choice.",
  },
  es: {
    title: "Consentimiento de investigación",
    intro: "Puede recibir servicios sin participar en un estudio. Lea cada uno y decida.",
    loading: "Cargando el consentimiento de investigación",
    none: "No hay estudios para revisar ahora.",
    agree: "Acepto participar",
    decline: "No acepto",
    withdraw: "Retirar mi consentimiento",
    granted: "Aceptado", declined: "No aceptado", withdrawn: "Retirado", undecided: "Sin decidir",
    savedGranted: "Guardamos su consentimiento.",
    savedWithdrawn: "Retiramos su consentimiento.",
    saved: "Guardamos su decisión.",
    loadError: "No pudimos cargar el consentimiento de investigación.",
    saveError: "No pudimos guardar su decisión.",
  },
};

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "include", ...init });
  const text = await response.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { throw new Error("bad response"); }
  if (!response.ok) throw new Error(body?.error || "failed");
  return body as T;
}

/** Research consent choices. `focusConsentId` (deep link) opens and highlights that agreement. */
export default function ResearchConsentPanel({ language = "en", focusConsentId }: { language?: Lang; focusConsentId?: string }) {
  const copy = RESEARCH_CONSENT_COPY[language];
  const [consents, setConsents] = useState<Consent[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const load = async () => {
    try { const result = await requestJson<{ consents: Consent[] }>("/api/profile/consents"); setConsents(result.consents); }
    catch { setError(copy.loadError); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    if (!focusConsentId || loading) return;
    document.getElementById(`consent-${focusConsentId}`)?.scrollIntoView?.({ block: "start" });
  }, [focusConsentId, loading]);
  const decide = async (documentId: string, decision: "granted" | "declined" | "withdrawn") => {
    setError(""); setMessage("");
    try { await requestJson("/api/profile/consents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ documentId, decision }) }); setMessage(decision === "granted" ? copy.savedGranted : decision === "withdrawn" ? copy.savedWithdrawn : copy.saved); await load(); }
    catch { setError(copy.saveError); }
  };
  if (loading) return <StatePanel kind="loading" title={copy.loading} />;
  const decisionLabel = (decision: Consent["decision"]) => decision === "granted" ? copy.granted : decision === "declined" ? copy.declined : decision === "withdrawn" ? copy.withdrawn : copy.undecided;
  return (
    <section className="zs-card" aria-labelledby="zs-research-consent" data-consent-panel>
      <div className="zs-card__row" style={{ justifyContent: "flex-start" }}>
        <span className="zs-list-row__icon" aria-hidden="true"><ClipboardCheck size={20} /></span>
        <div><h2 id="zs-research-consent" className="zs-card__title">{copy.title}</h2><p className="zs-card__sub">{copy.intro}</p></div>
      </div>
      {message && <div style={{ marginTop: 12 }}><Notice tone="success">{message}</Notice></div>}
      {error && <div style={{ marginTop: 12 }}><Notice tone="error">{error}</Notice></div>}
      {consents.length ? (
        <div className="zs-stack zs-stagger" style={{ marginTop: 14 }}>
          {consents.map((consent) => (
            <details key={consent.id} id={`consent-${consent.id}`} className="zs-card zs-card--flat" open={focusConsentId === consent.id || !consent.decision} data-deep-linked={focusConsentId === consent.id || undefined}>
              <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span><span className="zs-eyebrow">{consent.purpose.replaceAll("_", " ")} · v{consent.version}</span><span className="zs-card__title" style={{ display: "block", fontSize: 15 }}>{consent.title}</span></span>
                <Badge tone={consent.decision === "granted" ? "success" : consent.decision === "withdrawn" ? "warning" : consent.decision === "declined" ? "danger" : "neutral"}>{decisionLabel(consent.decision)}</Badge>
              </summary>
              <p className="zs-card__sub" style={{ whiteSpace: "pre-wrap", color: "var(--zs-theme-text)" }}>{consent.body}</p>
              <div className="zs-card__actions">
                {consent.decision !== "granted" && <Button size="sm" onClick={() => void decide(consent.id, "granted")}>{copy.agree}</Button>}
                {consent.decision !== "declined" && consent.decision !== "withdrawn" && <Button size="sm" tone="secondary" onClick={() => void decide(consent.id, "declined")}>{copy.decline}</Button>}
                {consent.decision === "granted" && <Button size="sm" tone="danger" onClick={() => void decide(consent.id, "withdrawn")}>{copy.withdraw}</Button>}
              </div>
            </details>
          ))}
        </div>
      ) : <p className="zs-card__sub" style={{ marginTop: 12 }}>{copy.none}</p>}
    </section>
  );
}
