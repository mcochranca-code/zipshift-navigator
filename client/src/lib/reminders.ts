import { useCallback, useEffect, useState } from "react";
import { MAX_REMINDERS, buildReminderIcs, reminderFileName, sanitizeReminders, type Reminder } from "../../../shared/reminders";
import { SESSION_KEYS, readSession, writeSession } from "./sessionStore";

/**
 * Session-only "Keep it" reminders. Stored with the session store, so they are gone when the tab
 * closes or the person taps End session, and kept on the device only when they opted in to
 * "Remember on this device". There is no network call anywhere in this module.
 */
const CHANGE_EVENT = "zipshift-reminders-change";

export function readReminders(): Reminder[] {
  return sanitizeReminders(readSession<unknown>(SESSION_KEYS.reminders, []));
}

function writeReminders(next: Reminder[]) {
  writeSession(SESSION_KEYS.reminders, next);
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHANGE_EVENT));
}

function newId() {
  try { return crypto.randomUUID(); } catch { return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`; }
}

/** Adds a reminder; returns false when the list is full or the entry is invalid. */
export function addReminder(input: Omit<Reminder, "id" | "createdAt">): Reminder | null {
  const current = readReminders();
  if (current.length >= MAX_REMINDERS) return null;
  const reminder: Reminder = { ...input, id: newId(), createdAt: Date.now() };
  const next = sanitizeReminders([...current, reminder]);
  if (!next.some((item) => item.id === reminder.id)) return null;
  writeReminders(next);
  return reminder;
}

export function removeReminder(id: string) {
  writeReminders(readReminders().filter((item) => item.id !== id));
}

/** Builds the .ics in the browser and hands it to the person as a download. */
export function downloadReminders(reminders: readonly Reminder[]) {
  if (!reminders.length || typeof document === "undefined") return;
  const blob = new Blob([buildReminderIcs(reminders)], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = reminderFileName(reminders);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useReminders() {
  const [reminders, setReminders] = useState<Reminder[]>(() => readReminders());
  useEffect(() => {
    const refresh = () => setReminders(readReminders());
    window.addEventListener(CHANGE_EVENT, refresh);
    return () => window.removeEventListener(CHANGE_EVENT, refresh);
  }, []);
  const add = useCallback((input: Omit<Reminder, "id" | "createdAt">) => addReminder(input), []);
  const remove = useCallback((id: string) => removeReminder(id), []);
  return { reminders, add, remove };
}
