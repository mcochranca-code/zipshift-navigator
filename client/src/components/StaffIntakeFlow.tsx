import { useState, type FormEvent } from "react";
import { CheckCircle2, ClipboardList } from "lucide-react";
import { Button, Card } from "./kit/Kit";
import { StaffField, StaffForm, StaffPageHeader } from "./staff/StaffKit";

type StaffIntakeFlowProps = { onBack: () => void; onComplete: (caseId: string) => void };

type IntakeState = { name: string; phone: string; situation: string; need: string; barrier: string; priority: "standard" | "high" | "urgent" | "low"; destination: string; consent: boolean };
type IntakeErrors = { name?: string; consent?: string };

/** Stage 1 · New intake. Same pattern as every staff form: step header, helper, inline errors, fixed action bar. */
export default function StaffIntakeFlow({ onBack, onComplete }: StaffIntakeFlowProps) {
  const [step, setStep] = useState<"connect" | "details" | "complete">("connect");
  const [state, setState] = useState<IntakeState>({ name: "", phone: "", situation: "", need: "Emergency shelter", barrier: "Transportation", priority: "high", destination: "Emergency Shelter & Housing Navigation", consent: false });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<IntakeErrors>({});
  const update = <K extends keyof IntakeState>(key: K, value: IntakeState[K]) => setState((current) => ({ ...current, [key]: value }));
  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    const errors: IntakeErrors = {};
    if (!state.name.trim()) errors.name = "Enter the client's name.";
    if (!state.consent) errors.consent = "Confirm the client agreed to this referral.";
    setFieldErrors(errors);
    if (Object.keys(errors).length) { setError("Enter the client name and document consent before submitting."); return; }
    setSaving(true); setError("");
    try {
      const response = await fetch("/api/intake", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ name: state.name.trim(), phone: state.phone.trim() || null, situation: state.situation.trim() || null, needs: [state.need], consent: state.consent, priority: state.priority, providerId: null, handoff: { outcome: "needs-review", failureReason: state.barrier, documentBurden: "none", transitFeasibility: "not-assessed", reviewConfirmed: true, destination: state.destination } }) });
      const payload = await response.json().catch(() => ({})) as { caseId?: string; error?: string };
      if (!response.ok || !payload.caseId) throw new Error(payload.error || "This intake could not be connected to ZipShift.");
      setStep("complete"); onComplete(payload.caseId);
    } catch (submissionError) { setError(submissionError instanceof Error ? submissionError.message : "The staff intake could not be saved."); }
    finally { setSaving(false); }
  };
  const priorityLabel = state.priority[0].toUpperCase() + state.priority.slice(1);

  return (
    <div className="zs-stack" aria-labelledby="staff-intake-title">
      <StaffPageHeader id="staff-intake-title" eyebrow="Stage 1 · New intake" title="Connect to ZipShift" subtitle="Capture only what the next team needs to start a referral. You can finish the handoff from care coordination." actions={<Button tone="ghost" size="sm" onClick={onBack}>Back</Button>} />

      {step === "connect" ? (
        <Card aria-labelledby="staff-intake-summary-title">
          <div className="zs-card__row"><span className="zs-list-row__icon" aria-hidden="true"><ClipboardList size={20} /></span><h2 id="staff-intake-summary-title" className="zs-card__title">Start a referral from what you know</h2></div>
          <dl className="zs-care-facts">
            <div><dt>Need</dt><dd>{state.need}</dd></div>
            <div><dt>Barrier</dt><dd>{state.barrier}</dd></div>
            <div><dt>Priority</dt><dd>{priorityLabel}</dd></div>
            <div><dt>CLIENT CONSENT</dt><dd>{state.consent ? "Documented" : "Required"}</dd></div>
            <div><dt>ZipShift destination</dt><dd>{state.destination}</dd></div>
          </dl>
          <div className="zs-action-bar"><Button onClick={() => setStep("details")}>Open ZipShift workflow</Button></div>
        </Card>
      ) : null}

      {step === "details" ? (
        <StaffForm id="staff-intake" step={1} total={2} title="Client and need" helper="Fill in the name and need, then confirm consent. Leave out clinical detail the next team does not need." errorSummary={error || null} busy={saving} submitLabel="Connect to ZipShift" onSubmit={(event) => void submit(event)} secondary={<Button tone="secondary" onClick={() => setStep("connect")}>Back</Button>}>
          <div className="zs-grid-2">
            <StaffField label="Client name" name="intake-name" error={fieldErrors.name}>{(props) => <input {...props} value={state.name} onChange={(event) => update("name", event.target.value)} placeholder="Full name" autoComplete="off" />}</StaffField>
            <StaffField label="Phone number" name="intake-phone" hint="Optional">{(props) => <input {...props} type="tel" value={state.phone} onChange={(event) => update("phone", event.target.value)} placeholder="Optional contact number" />}</StaffField>
            <StaffField label="Need" name="intake-need">{(props) => <select {...props} value={state.need} onChange={(event) => update("need", event.target.value)}><option>Emergency shelter</option><option>Food assistance</option><option>Medical care</option><option>Behavioral health</option><option>Transportation</option></select>}</StaffField>
            <StaffField label="Priority" name="intake-priority">{(props) => <select {...props} value={state.priority} onChange={(event) => update("priority", event.target.value as IntakeState["priority"])}><option value="urgent">Urgent</option><option value="high">High</option><option value="standard">Standard</option><option value="low">Low</option></select>}</StaffField>
          </div>
          <StaffField label="What is in the way" name="intake-barrier">{(props) => <textarea {...props} value={state.barrier} onChange={(event) => update("barrier", event.target.value)} placeholder="Document the access barrier" />}</StaffField>
          <StaffField label="Situation" name="intake-situation" hint="One or two sentences for the receiving team.">{(props) => <textarea {...props} value={state.situation} onChange={(event) => update("situation", event.target.value)} placeholder="Brief context for the receiving team" />}</StaffField>
          <div className="zs-field" data-invalid={fieldErrors.consent ? true : undefined}>
            <label className="zs-check"><input type="checkbox" checked={state.consent} onChange={(event) => update("consent", event.target.checked)} aria-describedby={fieldErrors.consent ? "intake-consent-error" : undefined} /> <span>Client consent is documented for this referral handoff.</span></label>
            {fieldErrors.consent ? <span id="intake-consent-error" className="zs-field__error">{fieldErrors.consent}</span> : null}
          </div>
        </StaffForm>
      ) : null}

      {step === "complete" ? (
        <Card tone="accent" aria-labelledby="staff-intake-done">
          <span className="zs-success-pop zs-list-row__icon" aria-hidden="true"><CheckCircle2 size={26} /></span>
          <h2 id="staff-intake-done" className="zs-card__title">Referral connected</h2>
          <p className="zs-card__sub">The case is in Referrals Dispatch, and the receiving team can take the next step.</p>
          <div className="zs-action-bar"><Button onClick={onBack}>Return to workspace</Button></div>
        </Card>
      ) : null}
    </div>
  );
}
