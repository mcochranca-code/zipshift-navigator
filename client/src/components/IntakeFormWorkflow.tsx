import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Download, FileText, Loader2, PenLine, Route, Save, Send, ShieldCheck, X } from "lucide-react";
import SignatureCanvas from "./SignatureCanvas";
import { useDialogA11y } from "../lib/a11y";
import { SESSION_KEYS, readSession } from "../lib/sessionStore";
import { HANDOFF_TYPES, HANDOFF_TYPE_LABELS, type HandoffType } from "../../../shared/handoffs";
import { STAFF_TEAMS } from "../../../shared/permissions";
import { toInputDate, type IntakeField, type IntakeFieldValues, type IntakeFormManifest, type WithheldReason } from "../../../shared/intakeForms/core";

/**
 * Fill → sign → hand off, in one dialog (bottom sheet on phones).
 * docs/intake-pdf-flow.md. Field values are PHI: they go only to the
 * intake-form routes, never to analytics, logs, or local storage.
 */

export type Language = "en" | "es";
export const INTAKE_FLOW_COPY = {
  en: {
    eyebrowFill: "Fillable official form", eyebrowSign: "Signature", eyebrowDone: "Completed", eyebrowHandoff: "Hand off",
    close: "Close", saveDraft: "Save draft", saving: "Saving…", saved: "Draft saved", unsaved: "Unsaved changes",
    page: "Page", of: "of", prevPage: "Previous page", nextPage: "Next page", jumpToPage: "Go to page",
    openBlank: "Open the official blank PDF", filled: "fields filled", reviewSign: "Review and sign",
    signIntro: "Signatures are drawn here, stored with an integrity hash, and stamped into the official PDF with the signer's name and date.",
    clientStep: "Client / participant signs first", staffStep: "Staff signs second", signerName: "Signer's full name",
    acknowledgement: "Acknowledgement", clientAck: "I reviewed the information on this form, it is accurate, and I agree to what it says.",
    staffAck: "I reviewed this completed form with the client or authorized participant and confirm the record is accurate.",
    recordClient: "Record client signature", recordStaff: "Record staff signature and finish", needNameAndInk: "Enter the signer's name and draw the signature.",
    backToForm: "Back to the form", reopen: "Reopen to edit",
    doneTitle: "Signed and saved to the case", doneBody: "The official PDF was filled, flattened, signed, and saved to this case with its SHA-256 hash.",
    download: "Download the completed PDF", generate: "Generate the PDF again", generationFailed: "Signatures are saved, but the PDF could not be generated yet.",
    nextForm: "Next form in the packet", handOff: "Hand off", packetDone: "Every form in this packet is signed.",
    handoffIntro: "Send the case to the receiving team or partner. Only the documents allowed below go with it (minimum necessary, 42 CFR Part 2).",
    handoffType: "Handoff type", toAgency: "Receiving agency ID (leave blank for your own agency)", toTeam: "Receiving team", anyTeam: "No specific team",
    priority: "Priority", standard: "Standard", urgent: "Urgent", preview: "Check what can go", send: "Send handoff",
    shares: "Goes with the handoff", withheld: "Stays here", sent: "Handoff sent. Its status shows on this case.",
    part2: "42 CFR Part 2 notice will travel with these records.", loading: "Loading…", required: "Signature fields are filled from the signature step.",
    restricted: "Restricted to its clinical team", packetProgress: "Form", stepFill: "Fill", stepSign: "Sign", stepHandoff: "Hand off",
  },
  es: {
    eyebrowFill: "Formulario oficial para llenar", eyebrowSign: "Firma", eyebrowDone: "Completado", eyebrowHandoff: "Transferir",
    close: "Cerrar", saveDraft: "Guardar borrador", saving: "Guardando…", saved: "Borrador guardado", unsaved: "Cambios sin guardar",
    page: "Página", of: "de", prevPage: "Página anterior", nextPage: "Página siguiente", jumpToPage: "Ir a la página",
    openBlank: "Abrir el PDF oficial en blanco", filled: "campos llenos", reviewSign: "Revisar y firmar",
    signIntro: "Las firmas se dibujan aquí, se guardan con un código de integridad y se estampan en el PDF oficial con el nombre y la fecha.",
    clientStep: "Primero firma el cliente / participante", staffStep: "Después firma el personal", signerName: "Nombre completo de quien firma",
    acknowledgement: "Declaración", clientAck: "Revisé la información de este formulario, es correcta y estoy de acuerdo con lo que dice.",
    staffAck: "Revisé este formulario completo con el cliente o participante autorizado y confirmo que el registro es correcto.",
    recordClient: "Guardar firma del cliente", recordStaff: "Guardar firma del personal y terminar", needNameAndInk: "Escriba el nombre y dibuje la firma.",
    backToForm: "Volver al formulario", reopen: "Reabrir para editar",
    doneTitle: "Firmado y guardado en el caso", doneBody: "El PDF oficial se llenó, se aplanó, se firmó y se guardó en este caso con su código SHA-256.",
    download: "Descargar el PDF completo", generate: "Generar el PDF otra vez", generationFailed: "Las firmas están guardadas, pero el PDF aún no se pudo generar.",
    nextForm: "Siguiente formulario del paquete", handOff: "Transferir", packetDone: "Todos los formularios de este paquete están firmados.",
    handoffIntro: "Envíe el caso al equipo o socio que lo recibe. Solo van los documentos permitidos abajo (mínimo necesario, 42 CFR Parte 2).",
    handoffType: "Tipo de transferencia", toAgency: "ID de la agencia receptora (déjelo vacío para su propia agencia)", toTeam: "Equipo receptor", anyTeam: "Sin equipo específico",
    priority: "Prioridad", standard: "Normal", urgent: "Urgente", preview: "Ver qué puede ir", send: "Enviar transferencia",
    shares: "Va con la transferencia", withheld: "Se queda aquí", sent: "Transferencia enviada. Su estado aparece en este caso.",
    part2: "El aviso de 42 CFR Parte 2 acompañará estos registros.", loading: "Cargando…", required: "Los campos de firma se llenan en el paso de firma.",
    restricted: "Restringido a su equipo clínico", packetProgress: "Formulario", stepFill: "Llenar", stepSign: "Firmar", stepHandoff: "Transferir",
  },
} as const;

const TEAM_LABELS: Record<string, { en: string; es: string }> = {
  intake_specialist: { en: "Intake", es: "Admisión" }, care_coordinator: { en: "Care coordination", es: "Coordinación de atención" },
  peer_support_specialist: { en: "Peer support", es: "Apoyo entre pares" }, sud_specialist: { en: "SUD", es: "Uso de sustancias" },
  behavioral_health_specialist: { en: "Behavioral health", es: "Salud conductual" }, medical_specialist: { en: "Medical", es: "Médico" },
  residential_care_specialist: { en: "Residential care", es: "Cuidado residencial" },
};

export type IntakeSessionView = { id: string; packetId: string | null; packetFormId: string; formSlug: string; title: string; status: string; version: number; filledFields: number; careDocumentId: string | null; completedFileId: string | null; handoffId: string | null; signatures?: Array<{ role: string; signedAt: number }> };
export type WorkflowTarget =
  | { kind: "form"; formId: string; packetId?: string | null }
  | { kind: "session"; sessionId: string; formId: string }
  | { kind: "packet"; packetId: string; items: Array<{ packetFormId: string; title: string; restricted: boolean; status: string; sessionId: string | null }> }
  | { kind: "handoff"; sessionIds: string[]; packetId?: string | null };
type Step = "loading" | "fill" | "sign" | "done" | "handoff";
type PlanItem = { sessionId: string; title: string; shared: boolean; part2: boolean; withheldReason: WithheldReason | null; withheldText: { en: string; es: string } | null };

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "include", ...init });
  const text = await response.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { throw new Error("Unexpected service response."); }
  if (!response.ok) { const error = new Error(body?.error || "Request failed.") as Error & { code?: string; status?: number }; error.code = body?.code; error.status = response.status; throw error; }
  return body as T;
}
const jsonInit = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

function FieldInput({ field, id, value, onChange, language }: { field: IntakeField; id: string; value: string | boolean | undefined; onChange: (value: string | boolean) => void; language: Language }) {
  const base = "mt-1.5 w-full rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] px-3 py-2.5 text-sm font-normal text-[var(--zs-theme-text)]";
  if (field.type === "checkbox") return <label htmlFor={id} className="flex min-h-[44px] items-start gap-3 rounded-lg border border-[var(--zs-color-border)] px-3 py-2 text-sm"><input id={id} type="checkbox" checked={value === true} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-brand" /><span>{field.label}</span></label>;
  if (field.type === "radio" || field.type === "dropdown") {
    if (field.type === "dropdown") return <label htmlFor={id} className="block text-sm font-bold">{field.label}<select id={id} value={typeof value === "string" ? value : ""} onChange={(event) => onChange(event.target.value)} className={base}><option value="">—</option>{(field.options ?? []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>;
    return <fieldset className="rounded-lg border border-[var(--zs-color-border)] px-3 py-2"><legend className="px-1 text-sm font-bold">{field.label}</legend><div className="mt-1 flex flex-wrap gap-x-4 gap-y-2">{(field.options ?? []).map((option, index) => <label key={option.value} htmlFor={`${id}-${index}`} className="flex min-h-[36px] items-center gap-2 text-sm"><input id={`${id}-${index}`} type="radio" name={id} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} className="h-4 w-4 accent-brand" />{option.label}</label>)}{typeof value === "string" && value && <button type="button" onClick={() => onChange("")} className="text-xs font-bold text-[var(--zs-theme-muted)] underline">{language === "es" ? "Borrar" : "Clear"}</button>}</div></fieldset>;
  }
  if (field.type === "textarea") return <label htmlFor={id} className="block text-sm font-bold">{field.label}<textarea id={id} value={typeof value === "string" ? value : ""} maxLength={field.maxLength ?? 8000} rows={3} onChange={(event) => onChange(event.target.value)} className={base} /></label>;
  if (field.type === "date") return <label htmlFor={id} className="block text-sm font-bold">{field.label}<input id={id} type="date" value={typeof value === "string" ? toInputDate(value) : ""} onChange={(event) => onChange(event.target.value)} className={base} /></label>;
  return <label htmlFor={id} className="block text-sm font-bold">{field.label}<input id={id} type="text" value={typeof value === "string" ? value : ""} maxLength={field.maxLength ?? 2000} onChange={(event) => onChange(event.target.value)} className={base} autoComplete="off" /></label>;
}

export default function IntakeFormWorkflow({ caseId, target, onClose, onMessage, onError, onChanged, language: languageProp }: { caseId: string; target: WorkflowTarget; onClose: () => void; onMessage: (message: string) => void; onError: (message: string) => void; onChanged?: () => void; language?: Language }) {
  const [language, setLanguage] = useState<Language>(() => languageProp ?? (readSession<string>(SESSION_KEYS.language, "en") === "es" ? "es" : "en"));
  const copy = INTAKE_FLOW_COPY[language];
  const dialogRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<Step>(target.kind === "handoff" ? "handoff" : "loading");
  const [manifest, setManifest] = useState<IntakeFormManifest | null>(null);
  const [formMeta, setFormMeta] = useState<{ id: string; title: string; storageUrl: string } | null>(null);
  const [session, setSession] = useState<IntakeSessionView | null>(null);
  const [values, setValues] = useState<IntakeFieldValues>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [signRole, setSignRole] = useState<"client" | "staff">("client");
  const [signerName, setSignerName] = useState("");
  const [acknowledgement, setAcknowledgement] = useState<string>(INTAKE_FLOW_COPY[language].clientAck);
  const [signature, setSignature] = useState("");
  const [busy, setBusy] = useState(false);
  const [completed, setCompleted] = useState<{ fileId: string | null; failed: boolean }>({ fileId: null, failed: false });
  const [packetIndex, setPacketIndex] = useState(() => target.kind === "packet" ? Math.max(0, target.items.filter((item) => !item.restricted).findIndex((item) => item.status !== "completed")) : 0);
  const [packetSessions, setPacketSessions] = useState<string[]>(() => target.kind === "handoff" ? target.sessionIds : target.kind === "packet" ? target.items.filter((item) => item.status === "completed" && item.sessionId).map((item) => item.sessionId!) : []);
  const [handoff, setHandoff] = useState({ type: "warm" as HandoffType, toAgencyId: "", toTeam: "", priority: "standard" });
  const [plan, setPlan] = useState<PlanItem[] | null>(null);
  const [part2Notice, setPart2Notice] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const headingId = "intake-workflow-title";

  const close = useCallback(() => { onChanged?.(); onClose(); }, [onChanged, onClose]);
  // Escape saves the draft, then closes (assigned below once saveDraft exists).
  const escapeRef = useRef<() => void>(close);
  useDialogA11y(dialogRef, true, () => escapeRef.current());

  const packetItems = target.kind === "packet" ? target.items.filter((item) => !item.restricted) : [];
  const currentFormId = target.kind === "form" || target.kind === "session" ? target.formId : packetItems[packetIndex]?.packetFormId;
  const packetId = target.kind === "packet" ? target.packetId : target.kind === "form" ? target.packetId ?? null : target.kind === "handoff" ? target.packetId ?? null : null;

  // Load the manifest and open (or resume) the session for the current form.
  useEffect(() => {
    if (target.kind === "handoff" || !currentFormId) return;
    let cancelled = false;
    (async () => {
      setStep("loading");
      try {
        const loaded = await requestJson<{ form: { id: string; title: string; storageUrl: string }; manifest: IntakeFormManifest }>(`/api/intake-library/forms/${currentFormId}/manifest`);
        const opened = target.kind === "session" && packetIndex === 0
          ? await requestJson<{ session: IntakeSessionView; values: IntakeFieldValues }>(`/api/care-portal/intake-forms/${target.sessionId}`)
          : await (async () => { const created = await requestJson<{ session: IntakeSessionView }>(`/api/care-portal/cases/${caseId}/intake-forms`, jsonInit("POST", { packetFormId: currentFormId, packetId })); return requestJson<{ session: IntakeSessionView; values: IntakeFieldValues }>(`/api/care-portal/intake-forms/${created.session.id}`); })();
        if (cancelled) return;
        setManifest(loaded.manifest); setFormMeta(loaded.form); setSession(opened.session); setValues(opened.values || {}); setDirty(false); setPageIndex(0);
        setCompleted({ fileId: opened.session.completedFileId, failed: opened.session.status === "signed" });
        if (opened.session.status === "completed") setStep("done");
        else if (opened.session.status === "signed") setStep("done");
        else if (opened.session.status === "awaiting_signatures") { const clientSigned = opened.session.signatures?.some((item) => item.role === "client"); startSigning(clientSigned ? "staff" : "client"); }
        else setStep("fill");
      } catch (error) { if (!cancelled) { onError(error instanceof Error ? error.message : "Unable to open the form."); close(); } }
    })();
    return () => { cancelled = true; };
  }, [currentFormId, packetIndex]);

  const pages = useMemo(() => {
    if (!manifest) return [] as Array<{ page: number; heading: string; fields: IntakeField[] }>;
    const byPage = new Map<number, IntakeField[]>();
    for (const field of manifest.fields) { if (field.signatureSlot || field.type === "signature") continue; byPage.set(field.page, [...(byPage.get(field.page) ?? []), field]); }
    return Array.from(byPage.entries()).sort(([a], [b]) => a - b).map(([page, fields]) => ({ page, heading: manifest.pageHeadings[String(page)] ?? "", fields }));
  }, [manifest]);
  const filledCount = useMemo(() => Object.values(values).filter((value) => value === true || (typeof value === "string" && value.trim() !== "")).length, [values]);
  const totalFillable = pages.reduce((sum, page) => sum + page.fields.length, 0);

  const saveDraft = async (quiet = false) => {
    if (!session || session.status !== "draft" || !dirty) return true;
    setSaving(true);
    try {
      const result = await requestJson<{ version: number; rejected: string[] }>(`/api/care-portal/intake-forms/${session.id}`, jsonInit("PATCH", { values, version: session.version }));
      setSession({ ...session, version: result.version }); setDirty(false); setStatus(copy.saved);
      if (!quiet) onMessage(copy.saved);
      return true;
    } catch (error) { onError(error instanceof Error ? error.message : "Unable to save the draft."); return false; } finally { setSaving(false); }
  };
  escapeRef.current = () => { void saveDraft(true).then(close); };
  // Autosave a few seconds after the last change.
  useEffect(() => { if (!dirty || step !== "fill") return; const timer = window.setTimeout(() => { void saveDraft(true); }, 2500); return () => window.clearTimeout(timer); }, [values, dirty, step]);

  const setValue = (name: string, value: string | boolean) => { setValues((current) => ({ ...current, [name]: value })); setDirty(true); setStatus(copy.unsaved); };
  const goPage = async (next: number) => { await saveDraft(true); setPageIndex(Math.max(0, Math.min(pages.length - 1, next))); dialogRef.current?.querySelector<HTMLElement>("[data-page-top]")?.focus(); };

  function startSigning(role: "client" | "staff") {
    setSignRole(role); setSignerName(""); setSignature(""); setAcknowledgement(role === "client" ? copy.clientAck : copy.staffAck); setStep("sign");
  }
  const submitForSignature = async () => {
    if (!session) return;
    if (!(await saveDraft(true))) return;
    setBusy(true);
    try {
      const result = await requestJson<{ careDocumentId: string }>(`/api/care-portal/intake-forms/${session.id}/submit`, jsonInit("POST", {}));
      setSession({ ...session, status: "awaiting_signatures", careDocumentId: result.careDocumentId });
      startSigning("client");
    } catch (error) { onError(error instanceof Error ? error.message : "Unable to send the form for signature."); } finally { setBusy(false); }
  };
  const reopen = async () => {
    if (!session) return;
    setBusy(true);
    try { await requestJson(`/api/care-portal/intake-forms/${session.id}/reopen`, jsonInit("POST", {})); const fresh = await requestJson<{ session: IntakeSessionView; values: IntakeFieldValues }>(`/api/care-portal/intake-forms/${session.id}`); setSession(fresh.session); setValues(fresh.values); setStep("fill"); }
    catch (error) { onError(error instanceof Error ? error.message : "Unable to reopen the form."); } finally { setBusy(false); }
  };
  const recordSignature = async () => {
    if (!session?.careDocumentId) return;
    if (signerName.trim().length < 2 || !signature) { onError(copy.needNameAndInk); return; }
    setBusy(true);
    try {
      const result = await requestJson<{ complete: boolean; completedFile: { fileId: string } | null; generationError: { error: string } | null }>(`/api/care-portal/documents/${session.careDocumentId}/signatures`, jsonInit("POST", { signerName: signerName.trim(), signerRole: signRole, consentText: acknowledgement, signatureMethod: "canvas", signatureDataUrl: signature }));
      if (!result.complete) { onMessage(language === "es" ? "Firma del cliente guardada." : "Client signature recorded."); startSigning("staff"); return; }
      setCompleted({ fileId: result.completedFile?.fileId ?? null, failed: !result.completedFile });
      if (result.generationError) onError(result.generationError.error);
      setSession({ ...session, status: result.completedFile ? "completed" : "signed", completedFileId: result.completedFile?.fileId ?? null });
      setPacketSessions((current) => (current.includes(session.id) ? current : [...current, session.id]));
      setStep("done");
      onChanged?.();
    } catch (error) { onError(error instanceof Error ? error.message : "Unable to record the signature."); } finally { setBusy(false); }
  };
  const regenerate = async () => {
    if (!session) return;
    setBusy(true);
    try { const result = await requestJson<{ fileId: string }>(`/api/care-portal/intake-forms/${session.id}/finalize`, jsonInit("POST", {})); setCompleted({ fileId: result.fileId, failed: false }); setSession({ ...session, status: "completed", completedFileId: result.fileId }); onChanged?.(); }
    catch (error) { onError(error instanceof Error ? error.message : "Unable to generate the PDF."); } finally { setBusy(false); }
  };

  const handoffSessionIds = target.kind === "handoff" ? target.sessionIds : target.kind === "packet" ? packetSessions : session ? [session.id] : [];
  const previewHandoff = async () => {
    setBusy(true);
    try {
      const query = new URLSearchParams({ sessionIds: handoffSessionIds.join(","), ...(handoff.toAgencyId.trim() ? { toAgencyId: handoff.toAgencyId.trim() } : {}), ...(handoff.toTeam ? { toTeam: handoff.toTeam } : {}) });
      const result = await requestJson<{ plan: PlanItem[]; part2Notice: string | null }>(`/api/care-portal/cases/${caseId}/intake-handoff/preview?${query}`);
      setPlan(result.plan); setPart2Notice(result.part2Notice);
    } catch (error) { onError(error instanceof Error ? error.message : "Unable to check the handoff."); } finally { setBusy(false); }
  };
  const sendHandoff = async () => {
    setBusy(true);
    try {
      await requestJson(`/api/care-portal/cases/${caseId}/intake-handoff`, jsonInit("POST", { sessionIds: handoffSessionIds, packetId, handoff: { type: handoff.type, toAgencyId: handoff.toAgencyId.trim() || null, toTeam: handoff.toTeam || null, priority: handoff.priority } }));
      onMessage(copy.sent); close();
    } catch (error) { onError(error instanceof Error ? error.message : "Unable to send the handoff."); } finally { setBusy(false); }
  };

  const nextInPacket = packetItems.findIndex((item, index) => index > packetIndex && item.status !== "completed");
  const page = pages[pageIndex];
  const eyebrow = step === "sign" ? copy.eyebrowSign : step === "done" ? copy.eyebrowDone : step === "handoff" ? copy.eyebrowHandoff : copy.eyebrowFill;
  const title = step === "handoff" ? copy.handOff : formMeta?.title ?? copy.loading;
  const stepIndex = step === "handoff" ? 2 : step === "sign" || step === "done" ? 1 : 0;

  return <div className="fixed inset-0 z-[95] flex items-end justify-center bg-[var(--zs-color-overlay)] p-0 backdrop-blur-sm sm:items-center sm:p-6">
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={headingId} className="zs-dialog-panel flex max-h-[95vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl bg-[var(--zs-theme-surface)] shadow-2xl sm:rounded-3xl">
      <header className="flex items-start justify-between gap-3 border-b border-[var(--zs-color-border)] p-5">
        <div className="min-w-0">
          <p className="text-xs font-black uppercase tracking-[.16em] text-[var(--zs-theme-primary-strong)]">{eyebrow}{target.kind === "packet" && packetItems.length ? ` · ${copy.packetProgress} ${packetIndex + 1} ${copy.of} ${packetItems.length}` : ""}</p>
          <h2 id={headingId} className="mt-1 text-xl font-black">{title}</h2>
          <ol className="mt-2 flex flex-wrap gap-2 text-[11px] font-bold" aria-label={language === "es" ? "Pasos" : "Steps"}>{[copy.stepFill, copy.stepSign, copy.stepHandoff].map((label, index) => <li key={label} aria-current={index === stepIndex ? "step" : undefined} className={`rounded-full px-2 py-0.5 ${index === stepIndex ? "bg-brand text-white" : "bg-[var(--zs-theme-surface-muted)] text-[var(--zs-theme-muted)]"}`}>{index + 1}. {label}</li>)}</ol>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div role="group" aria-label={language === "es" ? "Idioma" : "Language"} className="flex overflow-hidden rounded-lg border border-[var(--zs-color-border)] text-xs font-bold">{(["en", "es"] as Language[]).map((code) => <button key={code} type="button" aria-pressed={language === code} onClick={() => setLanguage(code)} className={`px-2 py-1.5 ${language === code ? "bg-[var(--zs-theme-text)] text-white" : "text-[var(--zs-theme-muted)]"}`}>{code.toUpperCase()}</button>)}</div>
          <button type="button" onClick={() => { void saveDraft(true).then(close); }} aria-label={copy.close} className="rounded-lg border border-[var(--zs-color-border)] p-2 text-[var(--zs-theme-muted)]"><X size={18} aria-hidden="true" /></button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        {step === "loading" && <p className="flex items-center gap-2 text-sm text-[var(--zs-theme-muted)]" role="status"><Loader2 size={16} className="animate-spin" aria-hidden="true" />{copy.loading}</p>}

        {step === "fill" && manifest && page && <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {formMeta && <a href={formMeta.storageUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-bold text-[var(--zs-theme-primary-strong)]"><FileText size={15} aria-hidden="true" />{copy.openBlank}</a>}
            <p className="text-xs font-bold text-[var(--zs-theme-muted)]">{filledCount} / {totalFillable} {copy.filled}</p>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="text-xs font-bold text-[var(--zs-theme-muted)]" htmlFor="intake-page-select">{copy.jumpToPage}</label>
            <select id="intake-page-select" value={pageIndex} onChange={(event) => void goPage(Number(event.target.value))} className="max-w-full rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] px-2 py-1.5 text-sm">{pages.map((item, index) => <option key={item.page} value={index}>{copy.page} {item.page}{item.heading ? ` · ${item.heading}` : ""}</option>)}</select>
          </div>
          <h3 tabIndex={-1} data-page-top className="mt-4 font-black outline-none">{copy.page} {page.page} {copy.of} {manifest.pageCount}{page.heading ? ` — ${page.heading}` : ""}</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">{page.fields.map((field, index) => <div key={field.name} className={field.type === "textarea" || field.type === "radio" || field.label.length > 60 ? "sm:col-span-2" : ""}><FieldInput field={field} id={`intake-field-${page.page}-${index}`} value={values[field.name]} onChange={(value) => setValue(field.name, value)} language={language} /></div>)}</div>
          <p className="mt-4 text-xs text-[var(--zs-theme-muted)]">{copy.required}</p>
        </div>}

        {step === "sign" && <div>
          <p className="text-sm text-[var(--zs-theme-muted)]">{copy.signIntro}</p>
          <ol className="mt-3 grid gap-2 sm:grid-cols-2">{(["client", "staff"] as const).map((role) => <li key={role} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-bold ${signRole === role ? "border-[var(--zs-theme-control-border)] bg-[var(--zs-theme-primary-soft)]" : "border-[var(--zs-color-border)] text-[var(--zs-theme-muted)]"}`}>{role === "client" && signRole === "staff" ? <CheckCircle2 size={16} className="text-[var(--zs-color-success-text)]" aria-hidden="true" /> : <PenLine size={16} aria-hidden="true" />}{role === "client" ? copy.clientStep : copy.staffStep}</li>)}</ol>
          <label className="mt-4 block text-sm font-bold" htmlFor="intake-signer-name">{copy.signerName}<input id="intake-signer-name" value={signerName} onChange={(event) => setSignerName(event.target.value)} autoComplete="off" className="mt-1.5 w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 text-sm font-normal" /></label>
          <label className="mt-3 block text-sm font-bold" htmlFor="intake-ack">{copy.acknowledgement}<textarea id="intake-ack" value={acknowledgement} onChange={(event) => setAcknowledgement(event.target.value)} rows={3} className="mt-1.5 w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 text-sm font-normal" /></label>
          <div className="mt-4"><SignatureCanvas key={signRole} onChange={setSignature} /></div>
        </div>}

        {step === "done" && <div className="space-y-3">
          {completed.fileId ? <div className="rounded-xl border border-[color-mix(in_srgb,var(--zs-color-success-text)_35%,transparent)] bg-[var(--zs-color-success-soft)] p-4 text-sm"><p className="flex items-center gap-2 font-black"><CheckCircle2 size={18} aria-hidden="true" />{copy.doneTitle}</p><p className="mt-1">{copy.doneBody}</p><a href={`/api/care-portal/files/${completed.fileId}/download`} className="mt-3 inline-flex items-center gap-2 rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] px-3 py-2 font-bold text-[var(--zs-theme-primary-strong)]"><Download size={15} aria-hidden="true" />{copy.download}</a></div>
            : <div role="alert" className="rounded-xl border border-[color-mix(in_srgb,var(--zs-color-warning-text)_35%,transparent)] bg-[var(--zs-color-warning-soft)] p-4 text-sm text-[var(--zs-color-warning-text)]"><p className="font-bold">{copy.generationFailed}</p><button type="button" disabled={busy} onClick={() => void regenerate()} className="mt-2 rounded-lg bg-brand px-3 py-2 font-bold text-white disabled:opacity-60">{copy.generate}</button></div>}
          {target.kind === "packet" && nextInPacket < 0 && <p className="text-sm font-bold">{copy.packetDone}</p>}
        </div>}

        {step === "handoff" && <div>
          <p className="text-sm text-[var(--zs-theme-muted)]">{copy.handoffIntro}</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-bold" htmlFor="intake-handoff-type">{copy.handoffType}<select id="intake-handoff-type" value={handoff.type} onChange={(event) => { setHandoff({ ...handoff, type: event.target.value as HandoffType }); setPlan(null); }} className="mt-1.5 w-full rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] px-3 py-2.5 text-sm font-normal">{HANDOFF_TYPES.map((type) => <option key={type} value={type}>{HANDOFF_TYPE_LABELS[type].label}</option>)}</select></label>
            <label className="text-sm font-bold" htmlFor="intake-handoff-team">{copy.toTeam}<select id="intake-handoff-team" value={handoff.toTeam} onChange={(event) => { setHandoff({ ...handoff, toTeam: event.target.value }); setPlan(null); }} className="mt-1.5 w-full rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] px-3 py-2.5 text-sm font-normal"><option value="">{copy.anyTeam}</option>{STAFF_TEAMS.map((team) => <option key={team} value={team}>{TEAM_LABELS[team]?.[language] ?? team}</option>)}</select></label>
            <label className="text-sm font-bold sm:col-span-2" htmlFor="intake-handoff-agency">{copy.toAgency}<input id="intake-handoff-agency" value={handoff.toAgencyId} onChange={(event) => { setHandoff({ ...handoff, toAgencyId: event.target.value }); setPlan(null); }} className="mt-1.5 w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 text-sm font-normal" autoComplete="off" /></label>
            <label className="text-sm font-bold" htmlFor="intake-handoff-priority">{copy.priority}<select id="intake-handoff-priority" value={handoff.priority} onChange={(event) => setHandoff({ ...handoff, priority: event.target.value })} className="mt-1.5 w-full rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] px-3 py-2.5 text-sm font-normal"><option value="standard">{copy.standard}</option><option value="urgent">{copy.urgent}</option></select></label>
          </div>
          {plan && <div className="mt-4 grid gap-3 sm:grid-cols-2" aria-live="polite">
            <div><h3 className="flex items-center gap-1 text-sm font-black"><ShieldCheck size={15} aria-hidden="true" />{copy.shares}</h3><ul className="mt-1 space-y-1 text-sm">{plan.filter((item) => item.shared).map((item) => <li key={item.sessionId} className="rounded-lg bg-[var(--zs-theme-surface-muted)] px-3 py-2">{item.title}</li>)}{!plan.some((item) => item.shared) && <li className="text-[var(--zs-theme-muted)]">—</li>}</ul></div>
            <div><h3 className="text-sm font-black">{copy.withheld}</h3><ul className="mt-1 space-y-1 text-sm">{plan.filter((item) => !item.shared).map((item) => <li key={item.sessionId} className="rounded-lg bg-[var(--zs-color-warning-soft)] px-3 py-2 text-[var(--zs-color-warning-text)]"><span className="font-bold">{item.title}</span><br />{item.withheldText?.[language]}</li>)}{!plan.some((item) => !item.shared) && <li className="text-[var(--zs-theme-muted)]">—</li>}</ul></div>
            {part2Notice && <p className="text-xs font-bold sm:col-span-2">{copy.part2} {part2Notice}</p>}
          </div>}
        </div>}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--zs-color-border)] p-4">
        <span className="text-xs font-bold text-[var(--zs-theme-muted)]" role="status" aria-live="polite">{saving ? copy.saving : status}</span>
        <div className="flex flex-wrap gap-2">
          {step === "fill" && <>
            <button type="button" disabled={pageIndex === 0} onClick={() => void goPage(pageIndex - 1)} className="inline-flex items-center gap-1 rounded-lg border border-[var(--zs-color-border)] px-3 py-2 text-sm font-bold disabled:opacity-40"><ArrowLeft size={15} aria-hidden="true" />{copy.prevPage}</button>
            <button type="button" disabled={pageIndex >= pages.length - 1} onClick={() => void goPage(pageIndex + 1)} className="inline-flex items-center gap-1 rounded-lg border border-[var(--zs-color-border)] px-3 py-2 text-sm font-bold disabled:opacity-40">{copy.nextPage}<ArrowRight size={15} aria-hidden="true" /></button>
            <button type="button" disabled={saving || !dirty} onClick={() => void saveDraft()} className="inline-flex items-center gap-1 rounded-lg border border-[var(--zs-color-border)] px-3 py-2 text-sm font-bold disabled:opacity-40"><Save size={15} aria-hidden="true" />{copy.saveDraft}</button>
            <button type="button" disabled={busy || filledCount === 0} onClick={() => void submitForSignature()} className="inline-flex items-center gap-1 rounded-lg bg-brand px-4 py-2 text-sm font-bold text-white disabled:opacity-50"><PenLine size={15} aria-hidden="true" />{copy.reviewSign}</button>
          </>}
          {step === "sign" && <>
            {signRole === "client" && <button type="button" disabled={busy} onClick={() => void reopen()} className="rounded-lg border border-[var(--zs-color-border)] px-3 py-2 text-sm font-bold">{copy.reopen}</button>}
            <button type="button" disabled={busy} onClick={() => void recordSignature()} className="inline-flex items-center gap-1 rounded-lg bg-brand px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{busy ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <PenLine size={15} aria-hidden="true" />}{signRole === "client" ? copy.recordClient : copy.recordStaff}</button>
          </>}
          {step === "done" && <>
            {target.kind === "packet" && nextInPacket >= 0 && <button type="button" onClick={() => setPacketIndex(nextInPacket)} className="inline-flex items-center gap-1 rounded-lg border border-[var(--zs-color-border)] px-3 py-2 text-sm font-bold">{copy.nextForm}<ArrowRight size={15} aria-hidden="true" /></button>}
            {completed.fileId && (target.kind !== "packet" || nextInPacket < 0) && <button type="button" onClick={() => setStep("handoff")} className="inline-flex items-center gap-1 rounded-lg bg-brand px-4 py-2 text-sm font-bold text-white"><Route size={15} aria-hidden="true" />{copy.handOff}</button>}
            <button type="button" onClick={close} className="rounded-lg border border-[var(--zs-color-border)] px-3 py-2 text-sm font-bold">{copy.close}</button>
          </>}
          {step === "handoff" && <>
            <button type="button" disabled={busy || !handoffSessionIds.length} onClick={() => void previewHandoff()} className="rounded-lg border border-[var(--zs-color-border)] px-3 py-2 text-sm font-bold disabled:opacity-50">{copy.preview}</button>
            <button type="button" disabled={busy || !plan} onClick={() => void sendHandoff()} className="inline-flex items-center gap-1 rounded-lg bg-brand px-4 py-2 text-sm font-bold text-white disabled:opacity-50"><Send size={15} aria-hidden="true" />{copy.send}</button>
          </>}
        </div>
      </footer>
    </div>
  </div>;
}
