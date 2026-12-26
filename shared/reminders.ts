/**
 * "Keep it" reminders (Paper Walls slide 27; procedural disenrollment): a person can set a
 * reminder for a listing follow-up or a benefit renewal (Medi-Cal, CalFresh, ...) without an
 * account. Reminders live in session storage (or on the device only when the person turned on
 * "Remember on this device") and are never sent to the server. The calendar file is built here,
 * in the browser, as a standard iCalendar (.ics) file the person's own calendar app imports.
 */

export const BENEFIT_PROGRAMS = ["medi_cal", "calfresh", "calworks", "general_assistance", "ssi", "other"] as const;
export type BenefitProgram = (typeof BENEFIT_PROGRAMS)[number];

/** How many days before the date the calendar alarm fires. 0 = on the day only. */
export const REMINDER_LEAD_DAYS = [0, 1, 3, 7, 14, 30] as const;
export type ReminderLeadDays = (typeof REMINDER_LEAD_DAYS)[number];

export type Reminder = {
  id: string;
  kind: "listing" | "benefit";
  title: string;
  /** Local calendar date, YYYY-MM-DD (all-day event). */
  date: string;
  leadDays: ReminderLeadDays;
  listingId?: string | null;
  program?: BenefitProgram | null;
  /** Short plain text shown in the calendar event (phone, address, what to bring). */
  details?: string | null;
  createdAt: number;
};

export const MAX_REMINDERS = 50;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isReminderDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

/** Keeps only well-formed reminders (storage can hold anything an older version wrote). */
export function sanitizeReminders(value: unknown): Reminder[] {
  if (!Array.isArray(value)) return [];
  const out: Reminder[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    if (typeof entry.id !== "string" || !/^[A-Za-z0-9-]{1,64}$/.test(entry.id)) continue;
    if (entry.kind !== "listing" && entry.kind !== "benefit") continue;
    if (typeof entry.title !== "string" || !entry.title.trim() || !isReminderDate(entry.date)) continue;
    const leadDays = (REMINDER_LEAD_DAYS as readonly number[]).includes(Number(entry.leadDays)) ? (Number(entry.leadDays) as ReminderLeadDays) : 0;
    const program = typeof entry.program === "string" && (BENEFIT_PROGRAMS as readonly string[]).includes(entry.program) ? (entry.program as BenefitProgram) : null;
    out.push({
      id: entry.id,
      kind: entry.kind,
      title: entry.title.trim().slice(0, 160),
      date: entry.date,
      leadDays,
      listingId: typeof entry.listingId === "string" ? entry.listingId.slice(0, 64) : null,
      program,
      details: typeof entry.details === "string" ? entry.details.slice(0, 500) : null,
      createdAt: typeof entry.createdAt === "number" ? entry.createdAt : 0,
    });
    if (out.length >= MAX_REMINDERS) break;
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
}

/** RFC 5545 TEXT escaping. */
export function escapeIcsText(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** RFC 5545 line folding: lines longer than 75 octets continue on the next line after a space. */
export function foldIcsLine(line: string) {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    const limit = parts.length ? 74 : 75; // continuation lines start with one space
    if (size + bytes > limit) { parts.push(current); current = ""; size = 0; }
    current += char;
    size += bytes;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

const compactDate = (date: string) => date.replaceAll("-", "");
function nextDay(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}
function utcStamp(ms: number) {
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

/**
 * One VCALENDAR with an all-day VEVENT per reminder. Each event gets a display alarm on the day
 * (9:00 local) and, when a lead time is set, another `leadDays` before. Works in Apple Calendar,
 * Google Calendar import, and Outlook. No account, no server.
 */
export function buildReminderIcs(reminders: readonly Reminder[], now: number = Date.now()) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ZipShift Navigator//Reminders//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  for (const reminder of reminders) {
    if (!isReminderDate(reminder.date)) continue;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${reminder.id}@zipshift-navigator`,
      `DTSTAMP:${utcStamp(now)}`,
      `DTSTART;VALUE=DATE:${compactDate(reminder.date)}`,
      `DTEND;VALUE=DATE:${compactDate(nextDay(reminder.date))}`,
      `SUMMARY:${escapeIcsText(reminder.title)}`,
    );
    if (reminder.details) lines.push(`DESCRIPTION:${escapeIcsText(reminder.details)}`);
    lines.push("TRANSP:TRANSPARENT", "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeIcsText(reminder.title)}`, "TRIGGER:PT9H", "END:VALARM");
    if (reminder.leadDays > 0) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeIcsText(reminder.title)}`, `TRIGGER:-P${reminder.leadDays}D`, "END:VALARM");
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}

export function reminderFileName(reminders: readonly Reminder[]) {
  if (reminders.length === 1) return `zipshift-reminder-${reminders[0].date}.ics`;
  return "zipshift-reminders.ics";
}
