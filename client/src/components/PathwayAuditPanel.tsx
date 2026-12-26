import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Plus, Route, Trash2 } from "lucide-react";
import ExportApprovalPanel from "./ExportApprovalPanel";
import { Button, Card, StatePanel } from "./kit/Kit";
import {
  AUDIT_CAPACITY_STATUSES,
  AUDIT_CHANNELS,
  AUDIT_CONTACT_STATUSES,
  AUDIT_EVENT_TYPES,
  AUDIT_FAILURE_REASONS,
  AUDIT_MISSINGNESS_CODES,
  AUDIT_REQUIREMENTS,
  type AgreementSummary,
  type AuditEventType,
  type PathwayAuditRecord,
} from "../../../shared/pathwayAudit";

type ListingOption = { id: string; name: string };
type DraftEvent = { type: AuditEventType; time: string };

const label = (code: string) => code.replaceAll("_", " ").replace("line 211", "211 line");
const today = () => new Date().toISOString().slice(0, 10);
/** "HH:MM" on the attempt date, read in the browser's own time zone, as epoch ms. */
function toMs(date: string, time: string) {
  if (!time) return null;
  const value = new Date(`${date}T${time}`).getTime();
  return Number.isFinite(value) ? value : null;
}

/**
 * Pathway-audit task events (The Route to Help, Appendix D3) for researchers and research coders.
 * Each submission is one rater's coding of one attempt; a second rater codes the same attempt ID
 * with their own rater ID. Agreement per item and the CSV export are computed by the server.
 */
export default function PathwayAuditPanel({ studyId, fetcher = fetch, canExport = false }: { studyId: string; fetcher?: typeof fetch; canExport?: boolean }) {
  const [attempts, setAttempts] = useState<PathwayAuditRecord[]>([]);
  const [agreement, setAgreement] = useState<AgreementSummary | null>(null);
  const [listings, setListings] = useState<ListingOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState({
    attemptKey: "", raterId: "R1", scenarioId: "", scenarioVersion: "", listingId: "", channel: "phone", attemptDate: today(), startTime: "", endTime: "",
    contactStatus: "reached_person", requirementEncountered: "not_disclosed", redirectDestination: "", capacityStatusObserved: "", actionableContact: "no", deadEnd: "no",
    failureReason: "none", missingnessCode: "", conditionAssignment: "", protocolVersion: "", notesRedacted: "",
  });
  const [events, setEvents] = useState<DraftEvent[]>([{ type: "call_placed", time: "" }]);
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm((current) => ({ ...current, [key]: event.target.value }));

  const load = async () => {
    setLoading(true); setError("");
    try {
      const response = await fetcher(`/api/research/studies/${encodeURIComponent(studyId)}/pathway-audits`, { credentials: "include" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((body as { error?: string }).error || "Unable to load pathway audits.");
      setAttempts((body as { attempts: PathwayAuditRecord[] }).attempts || []);
      setAgreement((body as { agreement: AgreementSummary }).agreement || null);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to load pathway audits."); } finally { setLoading(false); }
  };

  useEffect(() => { if (studyId) void load(); }, [studyId]);
  useEffect(() => {
    fetcher("/api/directory/listings", { credentials: "include" })
      .then((response) => (response.ok ? response.json() : { listings: [] }))
      .then((body: { listings?: ListingOption[] }) => setListings((body.listings || []).map((item) => ({ id: item.id, name: item.name }))))
      .catch(() => setListings([]));
  }, [fetcher]);

  const listingName = useMemo(() => new Map(listings.map((item) => [item.id, item.name])), [listings]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true); setError(""); setNotice("");
    try {
      const payload = {
        attemptKey: form.attemptKey, raterId: form.raterId, scenarioId: form.scenarioId, scenarioVersion: form.scenarioVersion || null, listingId: form.listingId, channel: form.channel, attemptDate: form.attemptDate,
        startAt: toMs(form.attemptDate, form.startTime), endAt: toMs(form.attemptDate, form.endTime),
        events: events.map((item, index) => ({ seq: index + 1, type: item.type, at: toMs(form.attemptDate, item.time) })),
        contactStatus: form.contactStatus, requirementEncountered: form.requirementEncountered, redirectDestination: form.redirectDestination || null, capacityStatusObserved: form.capacityStatusObserved || null,
        actionableContact: form.actionableContact === "yes", deadEnd: form.deadEnd === "yes", failureReason: form.failureReason, missingnessCode: form.missingnessCode || null,
        conditionAssignment: form.conditionAssignment || null, protocolVersion: form.protocolVersion || null, notesRedacted: form.notesRedacted || null,
      };
      const response = await fetcher(`/api/research/studies/${encodeURIComponent(studyId)}/pathway-audits`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((body as { error?: string }).error || "Unable to record the attempt.");
      setNotice(`Recorded attempt ${form.attemptKey} for rater ${form.raterId}.`);
      setForm((current) => ({ ...current, attemptKey: "", startTime: "", endTime: "", redirectDestination: "", notesRedacted: "" }));
      setEvents([{ type: "call_placed", time: "" }]);
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to record the attempt."); } finally { setSaving(false); }
  };

  const select = (key: keyof typeof form, options: readonly string[], allowBlank = false) => (
    <select value={form[key]} onChange={set(key)} className="zs-input" data-field={key}>
      {allowBlank && <option value="">—</option>}
      {options.map((option) => <option key={option} value={option}>{label(option)}</option>)}
    </select>
  );

  return (
    <Card as="section" aria-labelledby="pathway-audit-title" data-pathway-audit>
      <div className="zs-card__row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <div>
          <h2 id="pathway-audit-title" className="zs-card__title"><Route size={18} aria-hidden="true" /> Pathway audit (task events)</h2>
          <p className="zs-field__hint">One row per rater per attempt (Route to Help, Appendix D3). Two raters code the same attempt ID with different rater IDs. Rows cannot be edited; record an adjudication as a new row. Do not enter client or personal details.</p>
        </div>
      </div>
      {canExport && <div className="mb-4"><ExportApprovalPanel exportType="pathway-audit-csv" scopeId={studyId} title="Pathway-audit CSV (second approver)" /></div>}
      {error && <p role="alert" className="zs-notice zs-notice--error">{error}</p>}
      {notice && <p role="status" className="zs-notice zs-notice--success">{notice}</p>}

      <form onSubmit={(event) => void submit(event)} className="grid gap-3 md:grid-cols-3" aria-label="Record a pathway-audit attempt">
        <label className="zs-field"><span>Attempt ID</span><input required value={form.attemptKey} onChange={set("attemptKey")} className="zs-input" placeholder="A-001" /></label>
        <label className="zs-field"><span>Rater ID</span><input required value={form.raterId} onChange={set("raterId")} className="zs-input" /></label>
        <label className="zs-field"><span>Scenario ID</span><input required value={form.scenarioId} onChange={set("scenarioId")} className="zs-input" placeholder="S-shelter-tonight" /></label>
        <label className="zs-field"><span>Scenario version</span><input value={form.scenarioVersion} onChange={set("scenarioVersion")} className="zs-input" /></label>
        <label className="zs-field md:col-span-2"><span>Listing (service)</span>
          <select required value={form.listingId} onChange={set("listingId")} className="zs-input" data-field="listingId">
            <option value="">Choose a listing…</option>
            {listings.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.id})</option>)}
          </select>
        </label>
        <label className="zs-field"><span>Channel</span>{select("channel", AUDIT_CHANNELS)}</label>
        <label className="zs-field"><span>Attempt date</span><input type="date" required value={form.attemptDate} onChange={set("attemptDate")} className="zs-input" /></label>
        <label className="zs-field"><span>Start time</span><input type="time" value={form.startTime} onChange={set("startTime")} className="zs-input" /></label>
        <label className="zs-field"><span>End time</span><input type="time" value={form.endTime} onChange={set("endTime")} className="zs-input" /></label>

        <fieldset className="md:col-span-3" style={{ border: 0, padding: 0 }}>
          <legend className="font-bold">Event sequence</legend>
          <ol style={{ display: "grid", gap: 6, paddingLeft: 20 }}>
            {events.map((item, index) => (
              <li key={index} className="zs-btn-row" style={{ alignItems: "center" }}>
                <select aria-label={`Event ${index + 1} type`} value={item.type} onChange={(event) => setEvents((current) => current.map((entry, i) => (i === index ? { ...entry, type: event.target.value as AuditEventType } : entry)))} className="zs-input">
                  {AUDIT_EVENT_TYPES.map((type) => <option key={type} value={type}>{label(type)}</option>)}
                </select>
                <input aria-label={`Event ${index + 1} time`} type="time" value={item.time} onChange={(event) => setEvents((current) => current.map((entry, i) => (i === index ? { ...entry, time: event.target.value } : entry)))} className="zs-input" />
                <Button type="button" tone="ghost" size="sm" aria-label={`Remove event ${index + 1}`} onClick={() => setEvents((current) => current.filter((_, i) => i !== index))}><Trash2 size={14} aria-hidden="true" /></Button>
              </li>
            ))}
          </ol>
          <Button type="button" tone="secondary" size="sm" onClick={() => setEvents((current) => [...current, { type: "next_step_given", time: "" }])}><Plus size={14} aria-hidden="true" />Add event</Button>
        </fieldset>

        <label className="zs-field"><span>Contact status</span>{select("contactStatus", AUDIT_CONTACT_STATUSES)}</label>
        <label className="zs-field"><span>Requirement encountered</span>{select("requirementEncountered", AUDIT_REQUIREMENTS)}</label>
        <label className="zs-field"><span>Redirected to</span><input value={form.redirectDestination} onChange={set("redirectDestination")} className="zs-input" placeholder="Agency or line, if redirected" /></label>
        <label className="zs-field"><span>Capacity observed</span>{select("capacityStatusObserved", AUDIT_CAPACITY_STATUSES, true)}</label>
        <label className="zs-field"><span>Actionable contact</span>{select("actionableContact", ["no", "yes"])}</label>
        <label className="zs-field"><span>Dead end</span>{select("deadEnd", ["no", "yes"])}</label>
        <label className="zs-field"><span>Failure reason</span>{select("failureReason", AUDIT_FAILURE_REASONS)}</label>
        <label className="zs-field"><span>Missingness code</span>{select("missingnessCode", AUDIT_MISSINGNESS_CODES, true)}</label>
        <label className="zs-field"><span>Condition</span><input value={form.conditionAssignment} onChange={set("conditionAssignment")} className="zs-input" /></label>
        <label className="zs-field"><span>Protocol version</span><input value={form.protocolVersion} onChange={set("protocolVersion")} className="zs-input" /></label>
        <label className="zs-field md:col-span-2"><span>Notes (redacted)</span><textarea value={form.notesRedacted} onChange={set("notesRedacted")} maxLength={500} rows={2} className="zs-input" /></label>
        <div className="md:col-span-3"><Button type="submit" disabled={saving}>{saving ? "Saving…" : "Record attempt"}</Button></div>
      </form>

      <h3 className="mt-6 font-black">Inter-rater agreement</h3>
      {agreement && agreement.doubleCodedAttempts > 0 ? (
        <div className="overflow-x-auto">
          <p className="zs-field__hint">{agreement.doubleCodedAttempts} double-coded attempt{agreement.doubleCodedAttempts === 1 ? "" : "s"}. {agreement.note}</p>
          <table className="w-full text-left text-sm" data-agreement-table>
            <thead><tr><th scope="col">Item</th><th scope="col">Pairs</th><th scope="col">Agree</th><th scope="col">% agreement</th><th scope="col">Cohen's kappa</th></tr></thead>
            <tbody>{agreement.items.map((item) => <tr key={item.item}><td>{label(item.item.replace(/([A-Z])/g, "_$1").toLowerCase())}</td><td>{item.pairs}</td><td>{item.agreements}</td><td>{item.percentAgreement ?? "—"}</td><td>{item.kappa ?? "—"}</td></tr>)}</tbody>
          </table>
        </div>
      ) : <p className="zs-field__hint">No attempt has been coded by two raters yet.</p>}

      <h3 className="mt-6 font-black">Recorded attempts</h3>
      {loading ? <StatePanel kind="loading" title="Loading attempts…" /> : attempts.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr><th scope="col">Attempt</th><th scope="col">Rater</th><th scope="col">Date</th><th scope="col">Listing</th><th scope="col">Channel</th><th scope="col">Contact</th><th scope="col">Actionable</th><th scope="col">Dead end</th><th scope="col">Elapsed</th></tr></thead>
            <tbody>{attempts.slice(0, 100).map((attempt) => (
              <tr key={attempt.id}><td>{attempt.attemptKey}</td><td>{attempt.raterId}</td><td>{attempt.attemptDate}</td><td>{listingName.get(attempt.listingId) ?? attempt.listingId}</td><td>{label(attempt.channel)}</td><td>{label(attempt.contactStatus)}</td><td>{attempt.actionableContact ? "Yes" : "No"}</td><td>{attempt.deadEnd ? "Yes" : "No"}</td><td>{attempt.elapsedSeconds === null ? "—" : `${Math.round(attempt.elapsedSeconds / 60)} min`}</td></tr>
            ))}</tbody>
          </table>
        </div>
      ) : <StatePanel kind="empty" title="No pathway-audit attempts recorded for this study yet." />}
    </Card>
  );
}
