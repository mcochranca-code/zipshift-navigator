import { describe, expect, it } from "vitest";
import { buildReminderIcs, escapeIcsText, foldIcsLine, isReminderDate, reminderFileName, sanitizeReminders, type Reminder } from "./reminders";

const reminder = (overrides: Partial<Reminder> = {}): Reminder => ({ id: "r-1", kind: "benefit", title: "Medi-Cal: renewal is due", date: "2027-03-15", leadDays: 30, program: "medi_cal", listingId: null, details: "Renew at BenefitsCal.com, or with your county office; bring ID", createdAt: 1, ...overrides });

describe("reminder dates", () => {
  it("accepts real calendar dates only", () => {
    expect(isReminderDate("2028-02-29")).toBe(true);
    expect(isReminderDate("2027-02-29")).toBe(false);
    expect(isReminderDate("2027-3-1")).toBe(false);
    expect(isReminderDate(20270301)).toBe(false);
  });
});

describe("buildReminderIcs", () => {
  const ics = buildReminderIcs([reminder()], Date.UTC(2026, 11, 26, 17, 0, 0));
  const lines = ics.split("\r\n");

  it("is a CRLF iCalendar file with an all-day event and both alarms", () => {
    expect(ics.endsWith("\r\n")).toBe(true);
    expect(lines[0]).toBe("BEGIN:VCALENDAR");
    expect(lines).toContain("VERSION:2.0");
    expect(lines).toContain("UID:r-1@zipshift-navigator");
    expect(lines).toContain("DTSTAMP:20261226T170000Z");
    expect(lines).toContain("DTSTART;VALUE=DATE:20270315");
    expect(lines).toContain("DTEND;VALUE=DATE:20270316");
    expect(lines).toContain("TRIGGER:PT9H");
    expect(lines).toContain("TRIGGER:-P30D");
    expect(lines.filter((line) => line === "BEGIN:VEVENT")).toHaveLength(1);
  });

  it("escapes text and folds long lines at 75 octets", () => {
    expect(ics.replace(/\r\n /g, "")).toContain("DESCRIPTION:Renew at BenefitsCal.com\\, or with your county office\\; bring ID");
    expect(escapeIcsText("a\nb\\c")).toBe("a\\nb\\\\c");
    const folded = foldIcsLine(`SUMMARY:${"é".repeat(60)}`);
    for (const part of folded.split("\r\n")) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.split("\r\n").slice(1).every((part) => part.startsWith(" "))).toBe(true);
  });

  it("skips the lead alarm when the reminder is for the day itself, and rolls over month ends", () => {
    const same = buildReminderIcs([reminder({ leadDays: 0, date: "2027-01-31" })]);
    expect(same).not.toContain("TRIGGER:-P");
    expect(same).toContain("DTEND;VALUE=DATE:20270201");
  });

  it("names the file for one or many reminders", () => {
    expect(reminderFileName([reminder()])).toBe("zipshift-reminder-2027-03-15.ics");
    expect(reminderFileName([reminder(), reminder({ id: "r-2" })])).toBe("zipshift-reminders.ics");
  });
});

describe("sanitizeReminders", () => {
  it("drops malformed entries, clamps lead days, and sorts by date", () => {
    const clean = sanitizeReminders([reminder({ id: "b", date: "2027-05-01" }), { id: "bad id!", kind: "benefit", title: "x", date: "2027-01-01" }, reminder({ id: "a", date: "2027-01-01", leadDays: 99 as never }), "junk"]);
    expect(clean.map((item) => item.id)).toEqual(["a", "b"]);
    expect(clean[0].leadDays).toBe(0);
    expect(sanitizeReminders(null)).toEqual([]);
  });
});
