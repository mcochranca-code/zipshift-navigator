import { useState } from "react";
import { CalendarPlus, Download, Trash2 } from "lucide-react";
import { Button, Card } from "./kit/Kit";
import { downloadReminders, useReminders } from "../lib/reminders";
import { BENEFIT_PROGRAMS, REMINDER_LEAD_DAYS, isReminderDate, type BenefitProgram, type ReminderLeadDays } from "../../../shared/reminders";
import { BENEFIT_PROGRAM_LABELS, DIRECTORY_COPY, LEAD_DAY_LABELS, type DirectoryLanguage } from "../../../shared/directoryText";

/*
 * "Keep it" (Paper Walls slide 27): benefit-renewal and listing follow-up reminders without an
 * account. The list lives in the session store (this tab only, or this device when the person
 * opted in); each reminder downloads as a standard .ics calendar file. No network calls.
 */
export default function RemindersPanel({ language }: { language: DirectoryLanguage }) {
  const copy = DIRECTORY_COPY[language];
  const { reminders, add, remove } = useReminders();
  const [program, setProgram] = useState<BenefitProgram>("medi_cal");
  const [date, setDate] = useState("");
  const [leadDays, setLeadDays] = useState<ReminderLeadDays>(30);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const addRenewal = () => {
    if (!isReminderDate(date)) { setMessage({ kind: "error", text: copy.remindersBadDate }); return; }
    const added = add({ kind: "benefit", title: `${BENEFIT_PROGRAM_LABELS[program][language]}: ${copy.remindersRenewalTitle}`, date, leadDays, program, listingId: null, details: copy.remindersRenewalDetails });
    setMessage(added ? { kind: "ok", text: copy.remindAdded } : { kind: "error", text: copy.remindersFull });
    if (added) setDate("");
  };

  return (
    <Card as="section" className="zs-reminders" aria-labelledby="zs-reminders-title" data-reminders-panel>
      <h2 id="zs-reminders-title" className="zs-card__title"><CalendarPlus size={18} aria-hidden="true" /> {copy.remindersTitle}</h2>
      <p className="zs-field__hint">{copy.remindersIntro}</p>
      <div role="group" aria-label={copy.remindersTitle} className="zs-btn-row" style={{ alignItems: "flex-end" }}>
        <label className="zs-field"><span>{copy.remindersProgram}</span>
          <select value={program} onChange={(event) => setProgram(event.target.value as BenefitProgram)} className="zs-input" data-reminder-program>
            {BENEFIT_PROGRAMS.map((item) => <option key={item} value={item}>{BENEFIT_PROGRAM_LABELS[item][language]}</option>)}
          </select>
        </label>
        <label className="zs-field"><span>{copy.remindDate}</span><input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="zs-input" data-reminder-date /></label>
        <label className="zs-field"><span>{copy.remindLead}</span>
          <select value={leadDays} onChange={(event) => setLeadDays(Number(event.target.value) as ReminderLeadDays)} className="zs-input">
            {REMINDER_LEAD_DAYS.map((days) => <option key={days} value={days}>{LEAD_DAY_LABELS[days][language]}</option>)}
          </select>
        </label>
        <Button size="sm" onClick={addRenewal}>{copy.remindAdd}</Button>
      </div>
      {message && <p role={message.kind === "ok" ? "status" : "alert"} className={`zs-notice ${message.kind === "ok" ? "zs-notice--success" : "zs-notice--error"}`}>{message.text}</p>}
      {reminders.length ? (
        <>
          <ul className="zs-reminders__list" style={{ listStyle: "none", padding: 0, display: "grid", gap: 8 }}>
            {reminders.map((reminder) => (
              <li key={reminder.id} className="zs-card__row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }} data-reminder-id={reminder.id}>
                <span><strong>{reminder.date}</strong> · {reminder.title} · {LEAD_DAY_LABELS[reminder.leadDays][language]}</span>
                <span className="zs-btn-row">
                  <Button tone="secondary" size="sm" onClick={() => downloadReminders([reminder])} aria-label={`${copy.remindersDownload}: ${reminder.title}`}><Download size={14} aria-hidden="true" />{copy.remindersDownload}</Button>
                  <Button tone="ghost" size="sm" onClick={() => remove(reminder.id)} aria-label={`${copy.remindersRemove}: ${reminder.title}`}><Trash2 size={14} aria-hidden="true" />{copy.remindersRemove}</Button>
                </span>
              </li>
            ))}
          </ul>
          {reminders.length > 1 && <Button tone="secondary" size="sm" onClick={() => downloadReminders(reminders)}><Download size={14} aria-hidden="true" />{copy.remindersDownloadAll}</Button>}
        </>
      ) : (
        <p>{copy.remindersEmpty}</p>
      )}
    </Card>
  );
}
