// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CoverageUpdates, { COVERAGE_COPY, coverageReminder } from "./CoverageUpdates";
import { COVERAGE_EDITIONS } from "../../../shared/coverage-updates";
import { buildReminderIcs } from "../../../shared/reminders";
import type { CoverageEdition } from "../../../shared/coverageUpdates";
import { navGroups } from "../lib/routes";

const NOW = new Date(2026, 11, 26, 10, 0, 0); // December 26, 2026, local time
const JANUARY = COVERAGE_EDITIONS.find((edition) => edition.edition === "2027-01")!;
const DECEMBER: CoverageEdition = {
  ...JANUARY,
  edition: "2026-12",
  published_at: "2026-11-28",
  title: { en: "December 2026 coverage updates", es: "Novedades de cobertura de diciembre de 2026" },
  items: [{ ...JANUARY.items[0], id: "2026-12-older-item", title: { en: "An older reminder", es: "Un recordatorio anterior" }, checked_at: "2026-11-20" }],
};

const buttons = (container: HTMLElement) => Array.from(container.querySelectorAll("button"));
const byText = (container: HTMLElement, text: string) => buttons(container).find((button) => button.textContent?.replace(/\s+/g, " ").trim() === text);

describe("Coverage updates screen", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it("shows the current edition first with every item's date, what to do, and its checked source", async () => {
    await act(async () => root.render(<CoverageUpdates language="en" onBack={() => undefined} now={NOW} editions={[DECEMBER, JANUARY]} />));
    expect(container.querySelector("h1")?.textContent).toBe("Coverage updates");
    expect(container.querySelector("[data-edition]")?.getAttribute("data-edition")).toBe("2027-01");
    const cards = container.querySelectorAll("[data-coverage-item]");
    expect(cards.length).toBe(JANUARY.items.length);
    for (const card of Array.from(cards)) {
      const item = JANUARY.items.find((entry) => entry.id === card.getAttribute("data-coverage-item"))!;
      expect(card.textContent).toContain("What to do");
      expect(card.textContent).toContain(item.action.en);
      const link = card.querySelector("[data-coverage-source] a") as HTMLAnchorElement;
      expect(link.href).toBe(item.source_url);
      expect(card.textContent).toContain("Checked December 26, 2026");
      expect(card.querySelector("[data-effective-date]")?.textContent).toContain(item.effective_date ? "Starts or due:" : "Reminder, no set date");
    }
    // Dated items come first, soonest first.
    const dates = Array.from(cards).map((card) => card.querySelector("[data-effective-date]")!.getAttribute("data-effective-date")).filter((date) => date !== "none") as string[];
    expect(dates).toEqual([...dates].sort());
  });

  it("filters by plan and can reset to all plans", async () => {
    await act(async () => root.render(<CoverageUpdates language="en" onBack={() => undefined} now={NOW} editions={[JANUARY]} />));
    await act(async () => (container.querySelector("[data-plan-filter='Health Net']") as HTMLButtonElement).click());
    const shown = Array.from(container.querySelectorAll("[data-coverage-item]"));
    expect(shown.length).toBe(JANUARY.items.filter((item) => item.plan === "Health Net").length);
    expect(shown.every((card) => card.getAttribute("data-plan") === "Health Net")).toBe(true);
    expect((container.querySelector("[data-plan-filter='Health Net']") as HTMLButtonElement).getAttribute("aria-pressed")).toBe("true");
    await act(async () => (container.querySelector("[data-plan-filter='all']") as HTMLButtonElement).click());
    expect(container.querySelectorAll("[data-coverage-item]").length).toBe(JANUARY.items.length);
  });

  it("offers Add to calendar only on items dated today or later, and downloads an .ics", async () => {
    const createObjectURL = vi.fn(() => "blob:coverage");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    await act(async () => root.render(<CoverageUpdates language="en" onBack={() => undefined} now={NOW} editions={[JANUARY]} />));
    const calendarButtons = Array.from(container.querySelectorAll("[data-add-to-calendar]"));
    const expected = JANUARY.items.filter((item) => item.effective_date && item.effective_date >= "2026-12-26");
    expect(calendarButtons.map((button) => button.getAttribute("data-add-to-calendar")).sort()).toEqual(expected.map((item) => item.id).sort());
    expect(container.querySelector("[data-coverage-item='2027-01-high-unemployment-exception'] [data-add-to-calendar]")).toBeNull();
    await act(async () => (calendarButtons[0] as HTMLButtonElement).click());
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain(COVERAGE_COPY.en.calendarAdded);
  });

  it("builds a valid all-day calendar event from an item", () => {
    const item = JANUARY.items.find((entry) => entry.id === "2027-01-six-month-renewals")!;
    const ics = buildReminderIcs([coverageReminder(item, "es")], Date.UTC(2026, 11, 26));
    expect(ics).toContain("DTSTART;VALUE=DATE:20270301");
    expect(ics).toContain("TRIGGER:-P7D");
    expect(ics.replace(/\r\n /g, "")).toContain("SUMMARY:Medi-Cal: Algunos adultos renovarán cada 6 meses");
  });

  it("lists past editions in the archive and opens one", async () => {
    await act(async () => root.render(<CoverageUpdates language="en" onBack={() => undefined} now={NOW} editions={[DECEMBER, JANUARY]} />));
    const archive = container.querySelector("[data-coverage-archive]")!;
    expect(archive.textContent).toContain("December 2026 coverage updates");
    await act(async () => (archive.querySelector("[data-open-edition='2026-12']") as HTMLButtonElement).click());
    expect(container.querySelector("[data-edition]")?.getAttribute("data-edition")).toBe("2026-12");
    expect(container.textContent).toContain("An older reminder");
    await act(async () => byText(container, "Back to this month")!.click());
    expect(container.querySelector("[data-edition]")?.getAttribute("data-edition")).toBe("2027-01");
  });

  it("renders in Spanish with the human-check note", async () => {
    await act(async () => root.render(<CoverageUpdates language="es" onBack={() => undefined} now={NOW} editions={[JANUARY]} />));
    expect(container.querySelector("h1")?.textContent).toBe("Novedades de cobertura");
    expect(container.textContent).toContain("Qué hacer");
    expect(container.textContent).toContain(JANUARY.items[0].summary.es);
    expect(container.textContent).toContain("Revisado 26 de diciembre de 2026");
    expect(container.querySelector("[data-spanish-review-note]")).not.toBeNull();
  });

  it("is reachable from the main menu for everyone, signed in or not", () => {
    for (const ctx of [{ account: null }, { account: { role: "client" as const } }]) {
      const find = navGroups(ctx).find((group) => group.id === "find")!;
      expect(find.items.some((entry) => entry.route.screen === "coverage-updates")).toBe(true);
    }
  });
});
