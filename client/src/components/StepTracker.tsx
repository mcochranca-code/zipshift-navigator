import { useState } from "react";
import { ACCESS_BARRIERS, ACCESS_BARRIER_LABELS, type AccessBarrier } from "../../../shared/accessOutcomes";
import { STEP_COPY, STEP_KINDS, STEP_REQUIREMENTS, addStep, clearSteps, readSteps, removeLastStep, selfReportBody, stepsFor, suggestedBarriers, type StepEntry, type StepKind, type StepRequirement } from "../lib/stepTracker";
import { announce } from "../lib/a11y";

type Colors = { fg: string; subFg: string; borderColor: string; cardBg: string };

/**
 * Session-only step log for one place (brief (c)7), with an optional anonymous
 * self-report through /api/feedback using the 13 barrier codes.
 */
export default function StepTracker({ placeId, language, colors }: { placeId: string; language: "en" | "es"; colors: Colors }) {
  const copy = STEP_COPY[language];
  const [steps, setSteps] = useState<StepEntry[]>(() => stepsFor(placeId, readSteps()));
  const [askingRequirement, setAskingRequirement] = useState(false);
  const [rating, setRating] = useState<"easy" | "not_easy" | null>(null);
  const [barriers, setBarriers] = useState<AccessBarrier[] | null>(null);
  const [sendState, setSendState] = useState<"idle" | "sending" | "sent" | "failed" | "invalid">("idle");
  const { fg, subFg, borderColor, cardBg } = colors;

  const log = (kind: StepKind, requirement?: StepRequirement) => {
    if (kind === "blocked_requirement" && !requirement) { setAskingRequirement(true); return; }
    setAskingRequirement(false);
    setSteps(stepsFor(placeId, addStep(placeId, kind, requirement)));
    announce(copy.kinds[kind]);
  };

  const chosenBarriers = barriers ?? suggestedBarriers(steps);
  const toggleBarrier = (barrier: AccessBarrier) => {
    setBarriers(chosenBarriers.includes(barrier) ? chosenBarriers.filter((item) => item !== barrier) : [...chosenBarriers, barrier]);
  };

  const send = async () => {
    if (!rating || (rating === "not_easy" && chosenBarriers.length === 0)) { setSendState("invalid"); return; }
    setSendState("sending");
    try {
      // credentials: "omit" keeps the report anonymous even for a signed-in person.
      const response = await fetch("/api/feedback", { method: "POST", credentials: "omit", headers: { "Content-Type": "application/json" }, body: JSON.stringify(selfReportBody(rating, chosenBarriers)) });
      setSendState(response.ok ? "sent" : "failed");
      if (response.ok) announce(copy.sent);
    } catch {
      setSendState("failed");
    }
  };

  const chip = (active: boolean) => ({ minHeight: 44, padding: "8px 12px", borderRadius: 999, border: `2px solid ${active ? "var(--zs-color-brand)" : borderColor}`, background: active ? "var(--zs-color-brand)" : cardBg, color: active ? "var(--zs-theme-surface)" : fg, fontWeight: 700, fontSize: 14, cursor: "pointer" });

  return (
    <section aria-labelledby="zs-step-tracker" data-step-tracker style={{ marginBottom: 20, padding: "14px", border: `1px solid ${borderColor}`, borderRadius: 12 }}>
      <h2 id="zs-step-tracker" style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 800, color: fg }}>{copy.title}</h2>
      <p style={{ margin: "0 0 10px", fontSize: 13, color: subFg, lineHeight: 1.5 }}>{copy.intro}</p>
      <div role="group" aria-label={copy.title} style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {STEP_KINDS.map((kind) => <button key={kind} type="button" data-step-kind={kind} onClick={() => log(kind)} style={chip(kind === "blocked_requirement" && askingRequirement)}>{copy.kinds[kind]}</button>)}
      </div>
      {askingRequirement && <fieldset style={{ border: 0, padding: 0, margin: "12px 0 0" }}>
        <legend style={{ fontSize: 14, fontWeight: 800, color: fg, marginBottom: 8 }}>{copy.whichRequirement}</legend>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {STEP_REQUIREMENTS.map((requirement) => <button key={requirement} type="button" data-step-requirement={requirement} onClick={() => log("blocked_requirement", requirement)} style={chip(false)}>{copy.requirements[requirement]}</button>)}
          <button type="button" onClick={() => setAskingRequirement(false)} style={{ ...chip(false), borderStyle: "dashed" }}>{copy.cancel}</button>
        </div>
      </fieldset>}
      <h3 style={{ margin: "14px 0 6px", fontSize: 14, fontWeight: 800, color: fg }}>{copy.yourSteps}</h3>
      {steps.length === 0
        ? <p style={{ margin: 0, fontSize: 13, color: subFg }}>{copy.none}</p>
        : <ol data-step-list style={{ margin: 0, paddingLeft: 22, display: "grid", gap: 4, fontSize: 14, color: fg }}>
            {steps.map((step, index) => <li key={`${step.at}-${index}`}>{copy.kinds[step.kind]}{step.requirement ? `: ${copy.requirements[step.requirement]}` : ""} <span style={{ color: subFg, fontSize: 12 }}>· {new Date(step.at).toLocaleTimeString(language === "es" ? "es-US" : "en-US", { hour: "numeric", minute: "2-digit" })}</span></li>)}
          </ol>}
      {steps.length > 0 && <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
        <button type="button" onClick={() => setSteps(stepsFor(placeId, removeLastStep(placeId)))} style={{ ...chip(false), borderRadius: 10 }}>{copy.undo}</button>
        <button type="button" onClick={() => { clearSteps(placeId); setSteps([]); setBarriers(null); }} style={{ ...chip(false), borderRadius: 10 }}>{copy.clear}</button>
      </div>}
      {steps.length > 0 && <div data-self-report style={{ marginTop: 14, paddingTop: 12, borderTop: `1px solid ${borderColor}` }}>
        <h3 style={{ margin: "0 0 4px", fontSize: 14, fontWeight: 800, color: fg }}>{copy.shareTitle}</h3>
        <p style={{ margin: "0 0 10px", fontSize: 13, color: subFg, lineHeight: 1.5 }}>{copy.shareIntro}</p>
        {sendState === "sent"
          ? <p role="status" style={{ margin: 0, fontSize: 14, fontWeight: 700, color: "var(--zs-color-success-text)" }}>{copy.sent}</p>
          : <>
              <div role="group" aria-label={copy.shareTitle} style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
                <button type="button" aria-pressed={rating === "easy"} onClick={() => setRating("easy")} style={chip(rating === "easy")}>{copy.easy}</button>
                <button type="button" aria-pressed={rating === "not_easy"} onClick={() => setRating("not_easy")} style={chip(rating === "not_easy")}>{copy.notEasy}</button>
              </div>
              <fieldset style={{ border: 0, padding: 0, margin: "0 0 10px" }}>
                <legend style={{ fontSize: 13, fontWeight: 800, color: fg, marginBottom: 6 }}>{copy.barriersLabel}</legend>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {ACCESS_BARRIERS.map((barrier) => <button key={barrier} type="button" data-barrier={barrier} aria-pressed={chosenBarriers.includes(barrier)} onClick={() => toggleBarrier(barrier)} style={{ ...chip(chosenBarriers.includes(barrier)), minHeight: 40, fontSize: 13 }}>{ACCESS_BARRIER_LABELS[barrier][language]}</button>)}
                </div>
              </fieldset>
              {sendState === "invalid" && <p role="alert" style={{ margin: "0 0 8px", fontSize: 13, color: "var(--zs-color-danger-text)" }}>{copy.pickRating}</p>}
              {sendState === "failed" && <p role="alert" style={{ margin: "0 0 8px", fontSize: 13, color: "var(--zs-color-danger-text)" }}>{copy.failed}</p>}
              <button type="button" data-send-self-report onClick={() => void send()} disabled={sendState === "sending"} style={{ width: "100%", minHeight: 48, borderRadius: 10, border: "none", background: "var(--zs-color-brand)", color: "var(--zs-theme-on-primary)", fontWeight: 800, fontSize: 15, cursor: "pointer" }}>{sendState === "sending" ? copy.sending : copy.send}</button>
            </>}
      </div>}
    </section>
  );
}
