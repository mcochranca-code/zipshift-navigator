// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ListingCard } from "./CountyResourceDirectory";
import RemindersPanel from "./RemindersPanel";
import ListingReportsPanel from "./ListingReportsPanel";
import PathwayAuditPanel from "./PathwayAuditPanel";
import { FieldOperationsProvider, useFieldOperations } from "./field/FieldOperationsContext";
import { readReminders } from "../lib/reminders";
import { setRememberOnDevice } from "../lib/sessionStore";
import type { DirectoryListing } from "../../../shared/directory";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
async function settle() {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}
function setValue(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}
const button = (container: HTMLElement, text: string) => Array.from(container.querySelectorAll("button")).find((item) => item.textContent?.replace(/\s+/g, " ").trim() === text) as HTMLButtonElement | undefined;

const LISTING: DirectoryListing = {
  id: "ZS-D-0001", name: "Test Pantry", category: "food", extraCategories: [], subcategories: [], description: "", address: "1 Main St, Modesto, CA 95354", city: "Modesto", zip: "95354",
  phone: "209-555-0100", hours: "Mon 9:00-12:00", eligibility: "Anyone", documents: [], documentAlternatives: "not stated", documentsDisclosedBeforeVisit: "yes", spanishIntake: "yes",
  interpreterOnRequest: "no", walkIn: "yes", cost: "Free", transitRoute: "not stated", website: "", sourceUrl: "https://example.org", accessDate: "2026-12-10",
  verificationStatus: "public source, not staff-verified", sensitive: false, baselineListingId: null, origin: "public-research-2026-12-10", lat: null, lng: null,
} as unknown as DirectoryListing;

describe("research alignment UI", () => {
  let container: HTMLDivElement;
  let root: Root;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    sessionStorage.clear(); localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("sends a listing problem report with the optional note", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ received: true }, 202));
    await act(async () => root.render(<ListingCard listing={LISTING} language="en" favorite={false} onToggleFavorite={() => undefined} now={new Date("2026-12-21T18:00:00Z")} />));
    await act(async () => button(container, "Report a problem with this listing")!.click());
    await act(async () => setValue(container.querySelector("select[aria-label='What is wrong?']") as HTMLSelectElement, "hours"));
    await act(async () => setValue(container.querySelector("textarea[data-report-note]") as HTMLTextAreaElement, "Closes at noon on Mondays now"));
    await act(async () => button(container, "Send report")!.click());
    await settle();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/directory/listings/ZS-D-0001/report");
    expect(JSON.parse(init.body)).toEqual({ reason: "hours", note: "Closes at noon on Mondays now" });
    expect(container.textContent).toContain("A directory steward will check this listing.");
  });

  it("adds a session-only listing reminder without any network call", async () => {
    await act(async () => root.render(<><ListingCard listing={LISTING} language="en" favorite={false} onToggleFavorite={() => undefined} now={new Date()} /><RemindersPanel language="en" /></>));
    await act(async () => button(container, "Set a reminder")!.click());
    const dateInput = container.querySelector(".zs-directory-reminder input[data-reminder-date]") as HTMLInputElement;
    await act(async () => setValue(dateInput, "2027-01-15"));
    await act(async () => button(container, "Add reminder")!.click());
    expect(fetchMock).not.toHaveBeenCalled();
    const saved = readReminders();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ kind: "listing", date: "2027-01-15", listingId: "ZS-D-0001", title: "Follow up: Test Pantry" });
    expect(sessionStorage.getItem("zipshift.reminders")).not.toBeNull();
    expect(localStorage.getItem("zipshift.reminders")).toBeNull();
    expect(container.querySelector("[data-reminders-panel]")?.textContent).toContain("Follow up: Test Pantry");
  });

  it("keeps benefit-renewal reminders on the device only after Remember on this device", async () => {
    setRememberOnDevice(true);
    await act(async () => root.render(<RemindersPanel language="es" />));
    await act(async () => setValue(container.querySelector("select[data-reminder-program]") as HTMLSelectElement, "calfresh"));
    await act(async () => setValue(container.querySelector("input[data-reminder-date]") as HTMLInputElement, "2027-06-01"));
    await act(async () => button(container, "Agregar recordatorio")!.click());
    expect(JSON.parse(localStorage.getItem("zipshift.reminders") || "[]")[0]).toMatchObject({ kind: "benefit", program: "calfresh", date: "2027-06-01", leadDays: 30 });
    expect(fetchMock).not.toHaveBeenCalled();
    setRememberOnDevice(false);
  });

  it("shows the steward queue and resolves a report", async () => {
    const report = { id: "wi-1", listingId: "ZS-D-0001", listingName: "Test Pantry", reason: "phone", note: "New number 209-555-0101", source: "public_report", status: "open", createdAt: Date.UTC(2026, 11, 20), resolvedAt: null };
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ reports: [report], status: "open", canResolve: true }))
      .mockResolvedValueOnce(jsonResponse({ report: { ...report, status: "resolved" } }))
      .mockResolvedValueOnce(jsonResponse({ reports: [], status: "open", canResolve: true }));
    await act(async () => root.render(<ListingReportsPanel />));
    await settle();
    expect(container.textContent).toContain("Test Pantry");
    expect(container.textContent).toContain("Phone number is wrong");
    await act(async () => button(container, "Mark resolved")!.click());
    await settle();
    expect(fetchMock.mock.calls[1][0]).toBe("/api/staff/directory/reports/wi-1");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ status: "resolved" });
    expect(container.textContent).toContain("No open listing reports.");
  });

  it("renders the pathway-audit agreement table and posts an attempt", async () => {
    const agreement = { doubleCodedAttempts: 1, note: "n", items: [{ item: "contactStatus", pairs: 1, agreements: 1, percentAgreement: 100, kappa: null }] };
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/directory/listings") return jsonResponse({ listings: [{ id: "ZS-D-0001", name: "Test Pantry" }] });
      if (init?.method === "POST") return jsonResponse({ attempt: {} }, 201);
      return jsonResponse({ attempts: [], agreement });
    });
    await act(async () => root.render(<PathwayAuditPanel studyId="study-1" />));
    await settle();
    expect(container.querySelector("[data-agreement-table]")?.textContent).toContain("contact status");
    const form = container.querySelector("form[aria-label='Record a pathway-audit attempt']") as HTMLFormElement;
    await act(async () => setValue(form.querySelector("input[placeholder='A-001']") as HTMLInputElement, "A-009"));
    await act(async () => setValue(form.querySelector("input[placeholder='S-shelter-tonight']") as HTMLInputElement, "S1"));
    await act(async () => setValue(form.querySelector("select[data-field='listingId']") as HTMLSelectElement, "ZS-D-0001"));
    await act(async () => setValue(form.querySelector("select[data-field='actionableContact']") as HTMLSelectElement, "yes"));
    await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    await settle();
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST")!;
    expect(post[0]).toBe("/api/research/studies/study-1/pathway-audits");
    expect(JSON.parse(post[1].body)).toMatchObject({ attemptKey: "A-009", raterId: "R1", scenarioId: "S1", listingId: "ZS-D-0001", actionableContact: true, deadEnd: false, events: [{ seq: 1, type: "call_placed", at: null }] });
  });

  it("replays the field-tools queue on reconnect and keeps what did not sync", async () => {
    const CASE = "0f8fad5b-d9cb-469f-a165-70867728950e";
    localStorage.setItem("zipshift-field-queue", JSON.stringify([
      { id: "aaaaaaaa-0000-4000-8000-000000000001", kind: "soap-note", payload: { caseId: CASE }, createdAt: 1 },
      { id: "aaaaaaaa-0000-4000-8000-000000000002", kind: "capacity-report", payload: { status: "limited" }, createdAt: 2 },
    ]));
    const send = vi.fn(async () => ({ ok: true, status: 201 }));
    let ops: ReturnType<typeof useFieldOperations> | null = null;
    function Probe() { ops = useFieldOperations(); return <span data-queue={ops.queue.length} />; }
    await act(async () => root.render(<FieldOperationsProvider send={send}><Probe /></FieldOperationsProvider>));
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
    const stored = JSON.parse(localStorage.getItem("zipshift-field-queue") || "[]");
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ kind: "capacity-report", lastError: "no_sync_route" });
    await act(async () => ops!.discardUnsynced());
    expect(JSON.parse(localStorage.getItem("zipshift-field-queue") || "[]")).toEqual([]);
  });
});
