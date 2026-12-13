import { useEffect, useState } from "react";
import { Activity, ArrowLeft, CalendarDays, CheckCircle2, ClipboardList, FileDown, LockKeyhole, PauseCircle, PlayCircle, Save, ShieldCheck, UserRound } from "lucide-react";
import { downloadYellowBookPdf } from "../lib/yellowbookPdf";
import PatientSummaryCard from "./PatientSummaryCard";
import PatientActivityTimeline, { type PatientActivityEvent } from "./PatientActivityTimeline";

type EncounterStatus = "active" | "paused" | "discontinued" | "completed";

type Encounter = {
  id: string;
  caseId: string;
  caseNumber: string;
  patientName: string;
  chiefComplaint: string;
  narrative: string;
  encounterStatus: EncounterStatus;
  privacyMode: boolean;
  encounter: { question: string; response: string; barriers: string };
  plan: { immediate: string; followUp: string; referral: string };
  updatedAt: number;
  updatedByRole: string | null;
};

type EncounterState = Omit<Encounter, "id" | "updatedAt"> & { id?: string; updatedAt?: number; updatedByRole?: string | null };

type YellowBookEncounterProps = {
  caseId: string;
  caseNumber: string;
  clientName: string;
  serviceCategory: string;
  onBack: () => void;
};

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "include", ...init });
  const body = await response.text();
  let parsed: any = null;
  try { parsed = body ? JSON.parse(body) : null; } catch { throw new Error("The server returned an unexpected response."); }
  if (!response.ok) throw new Error(parsed?.error || "Request failed.");
  return parsed as T;
}

function defaultEncounter(caseId: string, caseNumber: string, clientName: string): Omit<Encounter, "id" | "updatedAt"> {
  return {
    caseId, caseNumber, patientName: clientName || "Client record",
    chiefComplaint: "", narrative: "", encounterStatus: "active", privacyMode: false,
    encounter: { question: "What would make the next 72 hours safer or more stable?", response: "", barriers: "" },
    plan: { immediate: "", followUp: "", referral: "" },
    updatedByRole: null,
  };
}

export default function YellowBookEncounter({ caseId, caseNumber, clientName, serviceCategory, onBack }: YellowBookEncounterProps) {
  const [encounter, setEncounter] = useState<EncounterState>(() => defaultEncounter(caseId, caseNumber, clientName));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [patientCardOpen, setPatientCardOpen] = useState(false);
  const [activityEvents, setActivityEvents] = useState<PatientActivityEvent[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    requestJson<{ encounter: Encounter | null }>(`/api/staff/yellowbook/cases/${caseId}`)
      .then((data) => { if (active && data.encounter) setEncounter(data.encounter); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : "Unable to load the encounter."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [caseId]);

  useEffect(() => {
    if (!encounter.id) {
      setActivityEvents([]);
      setActivityLoading(false);
      return;
    }
    let active = true;
    setActivityLoading(true);
    setActivityError(null);
    requestJson<{ events: PatientActivityEvent[] }>(`/api/staff/yellowbook/${encounter.id}/events`)
      .then((data) => { if (active) setActivityEvents(data.events); })
      .catch((err) => { if (active) setActivityError(err instanceof Error ? err.message : "Unable to load recent activity."); })
      .finally(() => { if (active) setActivityLoading(false); });
    return () => { active = false; };
  }, [encounter.id]);

  const update = <K extends keyof EncounterState>(key: K, value: EncounterState[K]) => setEncounter((current) => ({ ...current, [key]: value }));
  const updateNested = <K extends "encounter" | "plan", P extends keyof Encounter[K]>(group: K, key: P, value: Encounter[K][P]) => {
    setEncounter((current) => ({ ...current, [group]: { ...current[group], [key]: value } }));
  };

  const save = async (nextStatus?: EncounterStatus) => {
    setSaving(true); setError(null); setMessage(null);
    const next = { ...encounter, encounterStatus: nextStatus || encounter.encounterStatus };
    try {
      const result = encounter.id
        ? await requestJson<{ encounter: Encounter }>(`/api/staff/yellowbook/${encounter.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) })
        : await requestJson<{ encounter: Encounter }>("/api/staff/yellowbook", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) });
      setEncounter(result.encounter);
      setMessage(nextStatus === "paused" ? "Encounter paused with a safe-to-resume report." : "Encounter saved to the case record.");
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to save the encounter."); }
    finally { setSaving(false); }
  };

  const exportPdf = async () => {
    if (!encounter.id) {
      downloadYellowBookPdf({ caseNumber, patientName: encounter.patientName, privacyMode: encounter.privacyMode, encounterStatus: encounter.encounterStatus, updatedAt: encounter.updatedAt || Date.now(), chiefComplaint: encounter.chiefComplaint, narrative: encounter.narrative, encounterResponse: encounter.encounter.response, plan: encounter.plan });
      return;
    }
    try {
      const response = await fetch(`/api/staff/yellowbook/${encounter.id}/export.pdf`, { credentials: "include" });
      if (!response.ok) throw new Error("Unable to export the encounter PDF.");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `zipshift-yellowbook-${caseNumber}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
      setMessage("YellowBook PDF exported.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to export the encounter PDF.");
    }
  };

  if (loading) return <div className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-10 text-center text-sm text-[var(--zs-theme-muted)]">Loading YellowBook encounter…</div>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3"><button onClick={onBack} className="rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-2 text-[var(--zs-theme-muted)] hover:bg-[var(--zs-theme-surface-muted)]" aria-label="Back to cases"><ArrowLeft size={18} /></button><div><p className="text-xs font-black uppercase tracking-[0.18em] text-[var(--zs-theme-primary-strong)]">Ceramic encounter workspace</p><h2 className="mt-1 text-2xl font-black">YellowBook · {caseNumber}</h2></div></div>
        <div className="flex flex-wrap gap-2"><button onClick={exportPdf} className="inline-flex items-center gap-2 rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] px-3 py-2 text-sm font-bold text-[var(--zs-theme-text)] hover:bg-[var(--zs-theme-surface-muted)]"><FileDown size={16} />Export pause-safe PDF</button><button disabled={saving} onClick={() => void save()} className="inline-flex items-center gap-2 rounded-lg bg-brand px-3 py-2 text-sm font-bold text-white hover:bg-[var(--zs-theme-primary)] disabled:opacity-60"><Save size={16} />{saving ? "Saving" : "Save encounter"}</button></div>
      </div>
      {error && <div className="rounded-lg border border-[color-mix(in_srgb,var(--zs-color-danger)_35%,transparent)] bg-[var(--zs-color-danger-soft)] px-4 py-3 text-sm text-[var(--zs-color-danger-text)]">{error}</div>}
      {message && <div className="rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-primary-soft)] px-4 py-3 text-sm text-[var(--zs-theme-primary-strong)]">{message}</div>}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-5">
          <section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-5 shadow-[var(--zs-shadow-1)]"><div className="flex items-start justify-between gap-4"><PatientSummaryCard patientName={encounter.patientName} privacyMode={encounter.privacyMode} serviceCategory={serviceCategory} encounterStatus={encounter.encounterStatus} caseNumber={caseNumber} updatedAt={encounter.updatedAt} updatedByRole={encounter.updatedByRole} open={patientCardOpen} onOpenChange={setPatientCardOpen} /><div className="rounded-lg bg-[var(--zs-theme-primary-soft)] p-3 text-[var(--zs-theme-primary-strong)]"><UserRound size={22} /></div></div><PatientActivityTimeline events={activityEvents} privacyMode={encounter.privacyMode} loading={activityLoading} error={activityError} /><div className="mt-5 grid gap-4 md:grid-cols-2"><label className="text-sm font-bold text-[var(--zs-theme-text)]">Chief Complaint<textarea value={encounter.chiefComplaint} onChange={(event) => update("chiefComplaint", event.target.value)} className="mt-1.5 min-h-24 w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 font-normal outline-none focus:border-brand" placeholder="Primary need or reason for encounter" /></label><label className="text-sm font-bold text-[var(--zs-theme-text)]">Narrative<textarea value={encounter.narrative} onChange={(event) => update("narrative", event.target.value)} className="mt-1.5 min-h-24 w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 font-normal outline-none focus:border-brand" placeholder="Context, barriers, and client-stated goals" /></label></div><div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[var(--zs-theme-surface-muted)] px-3 py-3"><span className="inline-flex items-center gap-2 text-xs font-bold text-[var(--zs-theme-muted)]"><CalendarDays size={15} />Synthetic appointment context · {new Date().toLocaleDateString()}</span><button onClick={() => update("privacyMode", !encounter.privacyMode)} className={`inline-flex items-center gap-2 rounded-md px-3 py-2 text-xs font-black ${encounter.privacyMode ? "bg-[var(--zs-theme-hero)] text-white" : "bg-[var(--zs-theme-surface)] text-[var(--zs-theme-muted)]"}`}><LockKeyhole size={14} />{encounter.privacyMode ? "Privacy mode on" : "Enable privacy mode"}</button></div></section>
          <section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-5"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-wide text-[var(--zs-theme-muted)]">Encounter</p><h3 className="mt-1 text-lg font-black">Interview prompt</h3></div></div><label className="mt-5 block text-sm font-bold text-[var(--zs-theme-text)]">Current question<textarea value={encounter.encounter.question} onChange={(event) => updateNested("encounter", "question", event.target.value)} className="mt-1.5 min-h-20 w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 font-normal outline-none focus:border-brand" /></label><label className="mt-4 block text-sm font-bold text-[var(--zs-theme-text)]">Response and client narrative<textarea value={encounter.encounter.response} onChange={(event) => updateNested("encounter", "response", event.target.value)} className="mt-1.5 min-h-28 w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 font-normal outline-none focus:border-brand" placeholder="Document the response without adding unsupported assumptions." /></label><label className="mt-4 block text-sm font-bold text-[var(--zs-theme-text)]">Barriers identified<textarea value={encounter.encounter.barriers} onChange={(event) => updateNested("encounter", "barriers", event.target.value)} className="mt-1.5 min-h-20 w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 font-normal outline-none focus:border-brand" placeholder="Transportation, documentation, scheduling, or other access barriers" /></label></section>
          <section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-5"><div className="flex items-center gap-2"><ClipboardList size={18} className="text-[var(--zs-theme-primary-strong)]" /><div><p className="text-xs font-black uppercase tracking-wide text-[var(--zs-theme-muted)]">Plan</p><h3 className="mt-1 text-lg font-black">Next actions and follow-up</h3></div></div><div className="mt-5 grid gap-4 md:grid-cols-3">{(["immediate", "followUp", "referral"] as const).map((field) => <label key={field} className="text-sm font-bold text-[var(--zs-theme-text)]">{field === "immediate" ? "Immediate" : field === "followUp" ? "Follow-up" : "Referral"}<textarea value={encounter.plan[field]} onChange={(event) => updateNested("plan", field, event.target.value)} className="mt-1.5 min-h-24 w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 font-normal outline-none focus:border-brand" placeholder="Document next action" /></label>)}</div></section>
        </div>
        <aside className="space-y-5"><section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-5"><div className="flex items-center gap-2"><ShieldCheck size={18} className="text-[var(--zs-theme-primary-strong)]" /><h3 className="font-black">Patient details</h3></div><dl className="mt-5 space-y-4 text-sm"><div><dt className="text-xs font-bold uppercase tracking-wide text-[var(--zs-theme-muted)]">Case</dt><dd className="mt-1 font-black text-[var(--zs-theme-primary-strong)]">{caseNumber}</dd></div><div><dt className="text-xs font-bold uppercase tracking-wide text-[var(--zs-theme-muted)]">Service type</dt><dd className="mt-1 font-semibold text-[var(--zs-theme-text)]">{serviceCategory}</dd></div></dl></section><section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-5"><div className="flex items-center gap-2"><Activity size={18} className="text-[var(--zs-theme-primary-strong)]" /><h3 className="font-black">Encounter actions</h3></div><div className="mt-4 space-y-2"><button disabled={saving} onClick={() => void save("paused")} className="flex w-full items-center justify-center gap-2 rounded-lg border border-[color-mix(in_srgb,var(--zs-color-warning-text)_35%,transparent)] bg-[var(--zs-color-warning-soft)] px-3 py-2.5 text-sm font-black text-[var(--zs-color-warning-text)] hover:bg-[var(--zs-color-warning-soft)] disabled:opacity-60"><PauseCircle size={16} />Pause and save report</button><button disabled={saving} onClick={() => void save("active")} className="flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-primary-soft)] px-3 py-2.5 text-sm font-black text-[var(--zs-theme-primary-strong)] hover:bg-[var(--zs-theme-primary-soft)] disabled:opacity-60"><PlayCircle size={16} />Resume encounter</button><button disabled={saving} onClick={() => void save("completed")} className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--zs-theme-hero)] px-3 py-2.5 text-sm font-black text-white hover:bg-[var(--zs-theme-hero)] disabled:opacity-60"><CheckCircle2 size={16} />Complete encounter</button></div></section></aside>
      </div>
    </div>
  );
}
