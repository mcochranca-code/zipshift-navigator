import React, { useEffect, useState } from "react";
import { Link2, Route, Send } from "lucide-react";
import {
  CONFIRMATION_METHODS,
  DEAD_END_REASONS,
  DEAD_END_REASON_LABELS,
  DECLINE_REASONS,
  DECLINE_REASON_LABELS,
  HANDOFF_STATE_LABELS,
  HANDOFF_TYPES,
  HANDOFF_TYPE_LABELS,
  PROVISIONAL_CODE_LABEL,
  PROVISIONAL_CODE_SHORT,
  type HandoffState,
  type HandoffType,
} from "../../../shared/handoffs";

type Action = { to: HandoffState; as: string; needsConfirmation: boolean };
type HandoffView = {
  id: string;
  sequenceNo: number;
  type: HandoffType;
  typeLabel: string;
  state: HandoffState;
  stateLabel: string;
  priority: string;
  serviceCategory: string | null;
  providerName: string | null;
  fromAgencyName: string | null;
  toAgencyName: string | null;
  nextStep: string | null;
  open: boolean;
  actions: Action[];
  reasons: { decline: string | null; deadEnd: string | null; withdrawnBy: string | null; close: string | null };
  coding: { researchCode: string | null; ceClosureCode: string | null; hudReferralResult: string | null; fhirTaskStatus: string; reliabilityStatus: string };
  timestamps: Record<string, number | null>;
};
type Alternate = { providerId: string; organization: string; program: string | null; serviceCategory: string; phone: string | null; status: string };
type Provider = { record_id: string; org_name: string; program_name?: string; service_category?: string };

const CONFIRMATION_LABELS: Record<string, string> = { phone: "By phone", email: "By email", in_person: "In person", client_report: "The person told us" };
const formatDate = (value: number | null | undefined) => (value ? new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "include", ...init });
  const text = await response.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { throw new Error("The service returned an unexpected response."); }
  if (!response.ok) throw new Error(body?.error || "Request failed.");
  return body as T;
}

function reasonOptions(to: HandoffState): Array<[string, string]> {
  if (to === "declined") return DECLINE_REASONS.map((reason) => [reason, DECLINE_REASON_LABELS[reason]]);
  if (to === "dead_end") return DEAD_END_REASONS.map((reason) => [reason, DEAD_END_REASON_LABELS[reason]]);
  if (to === "withdrawn") return [["client", "The person withdrew"], ["sender", "We withdrew it"]];
  return [];
}

/**
 * Handoffs on one case (spec §2, PR 3): the state machine with owners, reasons
 * as codes, "Try next" alternates, and a single-use link for an agency that is
 * not on ZipShift. Every research and closure code shown here is provisional
 * until the reliability gate is met.
 */
export default function HandoffsPanel({ caseId, onMessage, onError }: { caseId: string; onMessage: (message: string) => void; onError: (message: string) => void }) {
  const [handoffs, setHandoffs] = useState<HandoffView[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [form, setForm] = useState({ type: "warm" as HandoffType, providerId: "", toAgencyId: "", priority: "standard", eligibilityConfirmed: false, capacityConfirmed: false });
  const [pending, setPending] = useState<{ handoffId: string; action: Action } | null>(null);
  const [reason, setReason] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [alternates, setAlternates] = useState<Record<string, Alternate[]>>({});
  const [ackLinks, setAckLinks] = useState<Record<string, { url: string; expiresAt: number }>>({});
  const [saving, setSaving] = useState(false);

  const load = async () => {
    if (!caseId) return;
    try { setHandoffs((await requestJson<{ handoffs: HandoffView[] }>(`/api/staff/cases/${caseId}/handoffs`)).handoffs); } catch (error) { onError(error instanceof Error ? error.message : "Unable to load handoffs."); }
  };
  useEffect(() => { void load(); setPending(null); setAlternates({}); setAckLinks({}); }, [caseId]);
  useEffect(() => { requestJson<Provider[] | { providers: Provider[] }>("/api/providers").then((body) => setProviders(Array.isArray(body) ? body : body.providers || [])).catch(() => setProviders([])); }, []);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await requestJson(`/api/staff/cases/${caseId}/handoffs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, providerId: form.providerId || null, toAgencyId: form.toAgencyId.trim() || null }) });
      onMessage("Handoff sent.");
      await load();
    } catch (error) { onError(error instanceof Error ? error.message : "Unable to send the handoff."); } finally { setSaving(false); }
  };

  const submit = async () => {
    if (!pending) return;
    setSaving(true);
    try {
      await requestJson(`/api/staff/handoffs/${pending.handoffId}/transitions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to: pending.action.to, reason: reason || null, confirmation: confirmation || null, idempotencyKey: `${pending.handoffId.slice(0, 8)}-${pending.action.to}-${Date.now()}` }) });
      onMessage(`Handoff ${HANDOFF_STATE_LABELS[pending.action.to].toLowerCase()}.`);
      setPending(null); setReason(""); setConfirmation("");
      await load();
    } catch (error) { onError(error instanceof Error ? error.message : "Unable to update the handoff."); } finally { setSaving(false); }
  };

  const tryNext = async (handoffId: string) => {
    try { setAlternates({ ...alternates, [handoffId]: (await requestJson<{ alternates: Alternate[] }>(`/api/staff/handoffs/${handoffId}/try-next`)).alternates }); } catch (error) { onError(error instanceof Error ? error.message : "Unable to load alternatives."); }
  };
  const ackLink = async (handoffId: string) => {
    try { const link = await requestJson<{ url: string; expiresAt: number }>(`/api/staff/handoffs/${handoffId}/ack-link`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }); setAckLinks({ ...ackLinks, [handoffId]: link }); } catch (error) { onError(error instanceof Error ? error.message : "Unable to create the link."); }
  };

  const options = pending ? reasonOptions(pending.action.to) : [];
  return <section aria-labelledby="handoffs-title" className="rounded-2xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-5 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2"><Route size={18} className="text-brand" aria-hidden="true" /><h3 id="handoffs-title" className="font-black">Handoffs</h3></div>
      <span className="rounded-full bg-[var(--zs-color-warning-soft)] px-2 py-1 text-[11px] font-bold text-[var(--zs-color-warning-text)]" title={PROVISIONAL_CODE_LABEL}>{PROVISIONAL_CODE_SHORT}<span className="zs-sr-only">: {PROVISIONAL_CODE_LABEL}</span></span>
    </div>
    <p className="mt-1 text-sm text-[var(--zs-theme-muted)]">Each step has an owner and a timer. The sender closes the loop. No free-text notes travel with a handoff.</p>
    <ol className="mt-3 space-y-2">{handoffs.map((handoff) => <li key={handoff.id} className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface-muted)] p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-bold">#{handoff.sequenceNo} · {handoff.typeLabel} → {handoff.toAgencyName || handoff.providerName || "Directory listing"}</p>
          <p className="mt-1 text-xs text-[var(--zs-theme-muted)]">{handoff.serviceCategory || "Service not recorded"} · {handoff.priority} · from {handoff.fromAgencyName || "your agency"}{handoff.timestamps.sentAt ? ` · sent ${formatDate(handoff.timestamps.sentAt)}` : ""}</p>
        </div>
        <span className="rounded-full bg-[var(--zs-theme-surface)] px-2 py-1 text-[11px] font-bold">{handoff.stateLabel}</span>
      </div>
      {(handoff.reasons.decline || handoff.reasons.deadEnd) && <p className="mt-1 text-xs text-[var(--zs-theme-muted)]">Reason: {handoff.reasons.decline ? DECLINE_REASON_LABELS[handoff.reasons.decline as keyof typeof DECLINE_REASON_LABELS] : DEAD_END_REASON_LABELS[handoff.reasons.deadEnd as keyof typeof DEAD_END_REASON_LABELS]}</p>}
      <p className="mt-1 text-[11px] text-[var(--zs-theme-muted)]">Research code {handoff.coding.researchCode ?? "—"} · CE {handoff.coding.ceClosureCode ?? "—"} · FHIR {handoff.coding.fhirTaskStatus} <span className="font-bold text-[var(--zs-color-warning-text)]">({PROVISIONAL_CODE_SHORT.toLowerCase()})</span></p>
      <div className="mt-2 flex flex-wrap gap-2">
        {handoff.actions.map((action) => <button key={action.to} type="button" disabled={saving} onClick={() => { setPending({ handoffId: handoff.id, action }); setReason(""); setConfirmation(""); }} className="rounded-lg border border-[var(--zs-color-border-strong)] bg-[var(--zs-theme-surface)] px-2 py-1 text-xs font-bold">{HANDOFF_STATE_LABELS[action.to]}{action.needsConfirmation ? " (confirmed)" : ""}</button>)}
        {(handoff.state === "declined" || handoff.state === "dead_end") && <button type="button" onClick={() => void tryNext(handoff.id)} className="rounded-lg border border-[var(--zs-theme-control-border)] bg-[var(--zs-theme-surface)] px-2 py-1 text-xs font-bold text-[var(--zs-theme-primary-strong)]">Try next</button>}
        {(handoff.state === "sent" || handoff.state === "received") && handoff.actions.some((action) => action.as === "sender_confirmed") && <button type="button" onClick={() => void ackLink(handoff.id)} className="inline-flex items-center gap-1 rounded-lg border border-[var(--zs-color-border-strong)] bg-[var(--zs-theme-surface)] px-2 py-1 text-xs font-bold"><Link2 size={12} aria-hidden="true" />Partner link</button>}
      </div>
      {pending?.handoffId === handoff.id && <div className="mt-3 grid gap-2 rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-3">
        {options.length > 0 && <label className="text-xs font-bold">Reason<select value={reason} onChange={(event) => setReason(event.target.value)} className="mt-1 block w-full rounded-lg border border-[var(--zs-color-border)] px-2 py-1.5 text-sm font-normal"><option value="">Choose a reason</option>{options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
        {pending.action.needsConfirmation && <label className="text-xs font-bold">How did you confirm this?<select value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="mt-1 block w-full rounded-lg border border-[var(--zs-color-border)] px-2 py-1.5 text-sm font-normal"><option value="">Choose one</option>{CONFIRMATION_METHODS.map((method) => <option key={method} value={method}>{CONFIRMATION_LABELS[method]}</option>)}</select></label>}
        <div className="flex gap-2"><button type="button" disabled={saving || (options.length > 0 && !reason) || (pending.action.needsConfirmation && !confirmation)} onClick={() => void submit()} className="rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60">Record: {HANDOFF_STATE_LABELS[pending.action.to]}</button><button type="button" onClick={() => setPending(null)} className="rounded-lg border border-[var(--zs-color-border)] px-3 py-1.5 text-xs font-bold">Cancel</button></div>
      </div>}
      {alternates[handoff.id] && <div className="mt-2"><p className="text-xs font-bold">Other listings for this need (alphabetical, not ranked)</p><ul className="mt-1 space-y-1 text-xs">{alternates[handoff.id].map((item) => <li key={item.providerId}>{item.organization}{item.program ? ` — ${item.program}` : ""} · {item.phone || "no phone listed"} · {item.status}</li>)}{!alternates[handoff.id].length && <li>No other listings in this category.</li>}</ul></div>}
      {ackLinks[handoff.id] && <p className="mt-2 break-all rounded-lg bg-[var(--zs-theme-surface)] p-2 text-xs">Send this link to the receiving agency. It works once and expires {formatDate(ackLinks[handoff.id].expiresAt)}: <span className="font-mono">{ackLinks[handoff.id].url}</span></p>}
    </li>)}{!handoffs.length && <li className="text-sm text-[var(--zs-theme-muted)]">No handoffs on this case yet.</li>}</ol>
    <form onSubmit={create} className="mt-4 grid gap-2 border-t border-[var(--zs-color-border)] pt-4">
      <p className="font-black">Send a handoff</p>
      <label className="text-xs font-bold text-[var(--zs-theme-muted)]">Type<select value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value as HandoffType })} className="mt-1 block w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2 text-sm font-normal">{HANDOFF_TYPES.map((type) => <option key={type} value={type}>{HANDOFF_TYPE_LABELS[type].label}</option>)}</select></label>
      <p className="text-xs text-[var(--zs-theme-muted)]">{HANDOFF_TYPE_LABELS[form.type].definition}</p>
      <label className="text-xs font-bold text-[var(--zs-theme-muted)]">Directory listing<select value={form.providerId} onChange={(event) => setForm({ ...form, providerId: event.target.value })} className="mt-1 block w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2 text-sm font-normal"><option value="">None</option>{providers.map((provider) => <option key={provider.record_id} value={provider.record_id}>{provider.org_name}{provider.program_name ? ` — ${provider.program_name}` : ""}</option>)}</select></label>
      <label className="text-xs font-bold text-[var(--zs-theme-muted)]">Receiving agency ID (onboarded or off-platform agency)<input value={form.toAgencyId} onChange={(event) => setForm({ ...form, toAgencyId: event.target.value })} className="mt-1 block w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2 text-sm font-normal" /></label>
      <label className="text-xs font-bold text-[var(--zs-theme-muted)]">Priority<select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })} className="mt-1 block w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2 text-sm font-normal"><option value="standard">Standard</option><option value="urgent">Urgent</option></select></label>
      {(form.type === "self" || form.type === "cold") && <div className="flex flex-wrap gap-4 text-xs font-bold text-[var(--zs-theme-muted)]"><label className="flex items-center gap-1"><input type="checkbox" checked={form.eligibilityConfirmed} onChange={(event) => setForm({ ...form, eligibilityConfirmed: event.target.checked })} />Eligibility confirmed</label><label className="flex items-center gap-1"><input type="checkbox" checked={form.capacityConfirmed} onChange={(event) => setForm({ ...form, capacityConfirmed: event.target.checked })} />Capacity confirmed</label></div>}
      <button disabled={saving || (!form.providerId && !form.toAgencyId.trim())} className="inline-flex w-fit items-center gap-2 rounded-lg bg-[var(--zs-theme-text)] px-3 py-2 text-sm font-bold text-white disabled:opacity-60"><Send size={15} aria-hidden="true" />Send handoff</button>
    </form>
  </section>;
}
