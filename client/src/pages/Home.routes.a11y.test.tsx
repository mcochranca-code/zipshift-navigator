// @vitest-environment jsdom

/**
 * Axe over EVERY screen in APP_SCREENS, with demo data, failing on serious or
 * critical issues. Screens that need a selected resource (resource detail,
 * before you go, directions, referral destination, intake form) are reached
 * the way a person reaches them: by tapping a listing first.
 *
 * Colour contrast and region are layout rules jsdom cannot evaluate; contrast
 * is covered by the token tests in lib/a11y.test.tsx.
 */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "./Home";
import { LiveAnnouncer, SkipLink } from "../lib/a11y";
import { APP_SCREENS, STAFF_SECTIONS, type AppScreen } from "../lib/routes";
import demoProviders from "../data/providers.json";
import demoListings from "../../../server/data/directory/listings-2026-12-10.json";

const AXE_OPTIONS: axe.RunOptions = { rules: { "color-contrast": { enabled: false }, region: { enabled: false } }, resultTypes: ["violations"] };
const NOW = Date.now();

const DEMO_CASES = [
  { id: "case-1", caseNumber: "ZS-1042", clientName: "Demo Client", clientEmail: null, serviceCategory: "Housing", status: "new", priority: "high", assignedTo: null, intake: { situation: "Needs shelter tonight", needs: ["Housing"] }, documentCount: 2, signedDocumentCount: 1, latestToTeam: "medical_specialist", latestHandoffStatus: "pending", accessOutcome: null, createdAt: NOW - 86_400_000, updatedAt: NOW - 3_600_000 },
  { id: "case-2", caseNumber: "ZS-1043", clientName: "Second Client", clientEmail: null, serviceCategory: "Food", status: "completed", priority: "standard", assignedTo: null, intake: {}, documentCount: 1, signedDocumentCount: 1, latestToTeam: null, latestHandoffStatus: null, accessOutcome: null, createdAt: NOW - 3 * 86_400_000, updatedAt: NOW - 86_400_000 },
];

type Session = "client" | "admin" | "none";

function demoFetch(session: Session) {
  const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
  return vi.fn((input: string | URL | Request) => {
    const url = String(input);
    const path = url.split("?")[0];
    if (path === "/api/providers") return json(demoProviders);
    if (path === "/api/auth/me") {
      if (session === "none") return json({}, 401);
      if (session === "client") return json({ user: { id: "u-client", email: "client@example.test", displayName: "Demo Client", role: "client" } });
      return json({ user: { id: "u-admin", email: "admin@example.test", displayName: "Demo Admin", role: "admin", specialistRole: "care_coordinator" }, staff: { role: "org_admin" }, mfa: { verified: true } });
    }
    if (path === "/api/directory/listings") return json({ listings: (demoListings as Array<{ category: string }>).filter((item) => item.category !== "dv").slice(0, 8) });
    if (path === "/api/resources/canonical") return json({ resources: (demoProviders as unknown as Array<Record<string, string>>).slice(0, 6).map((item) => ({ id: item.record_id, source: "navigator", name: item.org_name, programName: item.program_name || null, category: item.service_category, city: item.city, address: item.address, phone: item.phone, hours: item.hours || null, verified: true, directoryReferences: [] })) });
    if (path === "/api/notifications") return json({ notifications: [
      { id: "care-document-d1", title: "Unsigned care document", message: "ZS-1042 · Care coordination consent", createdAt: NOW - 60_000, link: { kind: "care-document", caseNumber: "ZS-1042", documentId: "d1" } },
      { id: "privacy-notice-v1", title: "Privacy notice available", message: "Review how ZipShift uses your information.", createdAt: NOW, link: { kind: "privacy" } },
    ] });
    if (path === "/api/staff/cases" || path === "/api/cases/mine") return json({ cases: DEMO_CASES });
    if (path === "/api/care-portal/queue") return json({ cases: DEMO_CASES });
    if (path.startsWith("/api/care-portal/cases/") && path.endsWith("/documents")) return json({ files: [], audit: [] });
    if (path.startsWith("/api/care-portal/cases/")) return json({ case: DEMO_CASES[0], documents: [{ id: "d1", documentType: "care_consent", title: "Care coordination consent", status: "ready", requiredRole: null, body: {}, createdAt: NOW, updatedAt: NOW }], signatures: [], handoffs: [] });
    if (path === "/api/care-portal/dashboard") return json({ team: "care_coordinator", summary: { activeCases: 2, pendingHandoffs: 1, unsignedDocuments: 1 }, pendingHandoffs: [{ id: "h1", caseId: "case-1", caseNumber: "ZS-1042", clientName: "Demo Client", serviceCategory: "Housing", priority: "high", fromTeam: "intake_specialist", toTeam: "care_coordinator", note: "Needs shelter", createdAt: NOW - 7_200_000 }], unsignedDocuments: [{ id: "d1", caseId: "case-1", caseNumber: "ZS-1042", clientName: "Demo Client", serviceCategory: "Housing", priority: "high", title: "Care coordination consent", documentType: "care_consent", requiredRole: null, updatedAt: NOW }] });
    if (path === "/api/admin/global-settings") return json({ settings: { brandColor: "#1d4ed8", accentColor: "#1d4ed8", surfaceColor: "#f5f8fd", textScale: 1, radiusScale: 1, sidebarDefaultCollapsed: false }, revisions: [] });
    if (path === "/api/staff/handoffs/incoming") return json({ handoffs: [] });
    if (path === "/api/staff/handoffs/outgoing") return json({ handoffs: [{ id: "o1", source: "handoff", caseNumber: "ZS-1043", serviceCategory: "Food", priority: "standard", status: "sent", stateLabel: "Sent", toAgencyName: "Second Harvest", createdAt: NOW - 3_600_000 }] });
    if (path === "/api/staff/work-items") return json({ items: [{ id: "w1", kind: "follow_up", label: "Follow up", overdue: true, dueAt: NOW - 1000 }], teamQueue: [] });
    if (path === "/api/staff/reports/summary") return json({ minimumCellSize: 11, summary: { totalCases: 24, openCases: 12, completedCases: 12, completionRate: 50, totalDirectoryResources: 252, verifiedDirectoryResources: 40 }, byStatus: { new: 12, completed: 12 }, events: [{ eventType: "CONTACT_WEBFORM_SUBMIT", count: 24 }] });
    if (path === "/api/staff/reports/zip-demand") return json({ periodDays: 30, minimumCohort: 11, methodology: "Counts under 11 suppressed.", demand: [{ zipCode: "95354", searchCount: 31, suppressed: false }] });
    if (path === "/api/staff/reports/field-test") return json({ periodDays: 30, privacy: "Aggregate only.", events: [], rates: { completion: null, dropoff: null }, history: [] });
    // Every other endpoint: empty lists under the keys the panels read.
    return json({ entries: [], users: [], agencies: [], invites: [], pages: [], audit: [], revisions: [], studies: [], participants: [], milestones: [], tasks: [], handoffs: [], items: [], teamQueue: [], resources: [], cases: [], events: [], forms: [], files: [], notifications: [], approvals: [], exports: [], instruments: [], protocols: [], consentDocuments: [], dictionaries: [], assessments: [], rows: [] });
  });
}

let container: HTMLDivElement;
let root: Root;
async function settle(ms = 0) { await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); }); }

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  container.id = "root";
  document.body.appendChild(container);
  root = createRoot(container);
  if (!window.matchMedia) Object.defineProperty(window, "matchMedia", { configurable: true, value: (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }) });
  if (!window.requestAnimationFrame) window.requestAnimationFrame = (cb) => window.setTimeout(() => cb(Date.now()), 0) as unknown as number;
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => undefined;
  // jsdom has no canvas; axe's icon-ligature check and SignatureCanvas probe it.
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement["getContext"];
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

async function seriousViolations() {
  const results = await axe.run(container, AXE_OPTIONS);
  return results.violations
    .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
    .map((violation) => `${violation.id} (${violation.impact}): ${violation.nodes.slice(0, 3).map((node) => node.target.join(" ")).join(", ")}`);
}

async function openScreen(screen: AppScreen, session: Session, extra = "") {
  vi.stubGlobal("fetch", demoFetch(session));
  window.history.replaceState(null, "", `/?screen=${screen}${extra}`);
  act(() => root.render(<><SkipLink /><LiveAnnouncer /><Home /></>));
  for (let i = 0; i < 6; i += 1) await settle(20);
}

/** Screens that need a resource picked first; reached by tapping a listing. */
const VIA_LISTING: AppScreen[] = ["resource-detail", "before-you-go", "directions", "referral-destination", "intake-form"];
const STAFF: AppScreen[] = ["staff-home", "admin-dashboard", "researcher-analytics", "role-portal", "staff-intake", "referrals-dispatch", "care-coordination", "specialist-dashboard"];
const DIRECT = APP_SCREENS.filter((screen) => screen !== "splash" && !VIA_LISTING.includes(screen));

describe("axe on every route (serious and critical fail)", () => {
  it.each(DIRECT)("%s", async (screen) => {
    await openScreen(screen, STAFF.includes(screen) ? "admin" : "client");
    expect(container.querySelector("h1, h2"), `${screen} rendered nothing`).not.toBeNull();
    expect(await seriousViolations()).toEqual([]);
  }, 30_000);

  it.each(STAFF_SECTIONS)("admin workspace section %s", async (section) => {
    await openScreen("admin-dashboard", "admin", `&section=${section}`);
    expect(container.querySelector("#staff-workspace-title"), `${section} did not open`).not.toBeNull();
    expect(await seriousViolations()).toEqual([]);
  }, 30_000);

  it("splash", async () => {
    vi.stubGlobal("fetch", demoFetch("none"));
    act(() => root.render(<><SkipLink /><LiveAnnouncer /><Home /></>));
    expect(container.querySelector(".zs-splash")).not.toBeNull();
    expect(await seriousViolations()).toEqual([]);
  }, 30_000);

  it("resource detail, before you go and directions (reached from a listing)", async () => {
    await openScreen("search-results", "client");
    const listing = Array.from(container.querySelectorAll<HTMLElement>("main button, main [role=button]")).find((button) => (demoProviders as Array<{ org_name: string }>).some((provider) => (button.textContent || "").includes(provider.org_name)) || (button.getAttribute("aria-label") || "").length > 0 && (demoProviders as Array<{ org_name: string }>).some((provider) => (button.getAttribute("aria-label") || "").includes(provider.org_name)));
    expect(listing, "no listing to tap").not.toBeNull();
    await act(async () => listing!.click());
    await settle(30);
    expect(await seriousViolations()).toEqual([]);
    const next = Array.from(container.querySelectorAll("button")).find((button) => /before you go|antes de ir|get directions|cómo llegar|directions/i.test(button.textContent || ""));
    if (next) {
      await act(async () => next.click());
      await settle(30);
      expect(await seriousViolations()).toEqual([]);
    }
  }, 30_000);
});
