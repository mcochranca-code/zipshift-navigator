// @vitest-environment jsdom

import React, { act } from "react";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRoot, type Root } from "react-dom/client";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "./Home";
import { LiveAnnouncer, SkipLink } from "../lib/a11y";
import providers from "../data/providers.json";
import { RETIRED_FIELD_PATTERN, RETIRED_SCORE_COLUMN } from "../../../shared/retiredFields";
import demoProviders from "../data/providers.json";

// Brief (c)1, (c)2, (c)3, (c)6, (c)11, (c)12, (e)2, (e)3.

const HERE = dirname(fileURLToPath(import.meta.url));
const readSource = (path: string) => readFileSync(join(HERE, path), "utf8");

const AXE_OPTIONS: axe.RunOptions = { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } };

let container: HTMLDivElement;
let root: Root;

async function settle(ms = 0) {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
}

function buttonByText(label: string) {
  const button = Array.from(container.querySelectorAll("button")).find((candidate) => candidate.textContent?.replace(/\s+/g, " ").trim() === label);
  if (!button) throw new Error(`Button not found: ${label}`);
  return button as HTMLButtonElement;
}

function zipshiftKeys(store: Storage) {
  return Array.from({ length: store.length }, (_, index) => store.key(index)).filter((key): key is string => Boolean(key && key.startsWith("zipshift")));
}

async function renderAndOpenFirstResult(viewAll = "View all") {
  act(() => root.render(<><SkipLink /><LiveAnnouncer /><Home /></>));
  await settle(2400);
  act(() => buttonByText(viewAll).click());
  await settle(30);
  act(() => container.querySelector<HTMLButtonElement>("button[data-result-card]")!.click());
  await settle(40);
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  container.id = "root";
  document.body.appendChild(container);
  root = createRoot(container);
  // The public finder loads its listings from /api/providers; these tests use the bundled demo records.
  vi.stubGlobal("fetch", vi.fn((url: string) => String(url) === "/api/providers" ? Promise.resolve(new Response(JSON.stringify(demoProviders), { status: 200, headers: { "content-type": "application/json" } })) : Promise.resolve(new Response(JSON.stringify({}), { status: 401, headers: { "content-type": "application/json" } }))));
  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", { configurable: true, value: (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }) });
  }
  if (!window.requestAnimationFrame) window.requestAnimationFrame = (cb) => window.setTimeout(() => cb(Date.now()), 0) as unknown as number;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

describe("session-only by default", () => {
  it("keeps saved places and history in this session only, with no cross-visit analytics key", async () => {
    // Data an older version left on the device is dropped for visitors who never opted in.
    localStorage.setItem("zipshift.saved.local", JSON.stringify(["PV-0001"]));
    localStorage.setItem("zipshift.field-test.session", "old-key");
    await renderAndOpenFirstResult();
    expect(localStorage.getItem("zipshift.saved.local")).toBeNull();
    expect(localStorage.getItem("zipshift.field-test.session")).toBeNull();

    act(() => buttonByText("Save").click());
    await settle(10);
    expect(JSON.parse(sessionStorage.getItem("zipshift.recent.local") || "[]")).toHaveLength(1);
    expect(JSON.parse(sessionStorage.getItem("zipshift.saved.local") || "[]")).toHaveLength(1);
    expect(zipshiftKeys(localStorage)).toEqual([]);

    // The anonymous field event carries a key, but it is never written to storage.
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;
    const eventCall = fetchMock.mock.calls.find(([url]) => url === "/api/analytics/field-event");
    expect(eventCall).toBeTruthy();
    const body = JSON.parse(String((eventCall![1] as RequestInit).body));
    expect(body.sessionKey).toBeTruthy();
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(body.sessionKey);
  }, 20000);

  it("clears everything with one tap on End session", async () => {
    await renderAndOpenFirstResult();
    act(() => buttonByText("Save").click());
    await settle(10);
    expect(zipshiftKeys(sessionStorage).length).toBeGreaterThan(0);

    const endButton = container.querySelector<HTMLButtonElement>("button[data-end-session]")!;
    expect(endButton.getAttribute("aria-label")).toBe("End session and clear this phone");
    act(() => endButton.click());
    await settle(30);

    expect(zipshiftKeys(localStorage)).toEqual([]);
    const leftover = zipshiftKeys(sessionStorage).filter((key) => !/language|largeText|lowData/.test(key));
    expect(leftover).toEqual([]);
    expect(container.textContent).toContain("Session ended. Nothing from this visit is kept on this phone.");
    expect(container.textContent).not.toContain("Pick up where you left off");
    act(() => Array.from(container.querySelectorAll('nav[aria-label="Primary"] button')).find((b) => b.textContent?.includes("Saved"))!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await settle(20);
    expect(container.textContent).toContain("No saved resources yet");
  }, 20000);

  it("remembers on this device only after an explicit opt-in with a plain warning", async () => {
    act(() => root.render(<><SkipLink /><LiveAnnouncer /><Home /></>));
    await settle(2400);
    // "More" moved from the tab bar into the menu as "Settings and more".
    act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Open menu"]')!.click());
    await settle(10);
    act(() => Array.from(container.querySelectorAll('[role="dialog"] button')).find((b) => b.textContent?.includes("Settings and more"))!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await settle(30);
    const toggle = container.querySelector<HTMLButtonElement>('button[role="switch"][aria-label="Remember on this device"]')!;
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(container.textContent).toContain("This session only: nothing is kept");
    act(() => toggle.click());
    await settle(10);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(localStorage.getItem("zipshift.rememberDevice")).toBe("true");
    expect(container.textContent).toContain("Anyone who uses this phone can see them");
    act(() => toggle.click());
    await settle(10);
    expect(zipshiftKeys(localStorage)).toEqual([]);
  }, 20000);
});

describe("honest record details", () => {
  it("shows provenance, a stale label, document states, referral rules, and Try Next before contact", async () => {
    await renderAndOpenFirstResult();
    const main = container.querySelector("main")!;
    expect(main.querySelector("[data-provenance]")!.textContent).toContain("Sample data — not checked by staff");
    expect(main.querySelector("[data-stale-label]")!.textContent).toBe("May be out of date");
    expect(main.textContent).not.toContain("Verified Provider");
    expect(main.querySelector("[data-source]")!.textContent).toContain("A listing does not guarantee service.");

    // Requirements come before the first contact action in reading order.
    const requirements = main.querySelector("[data-requirements]")!;
    const firstCall = Array.from(main.querySelectorAll("button, a")).find((el) => /^Call/.test(el.textContent?.trim() || ""))!;
    expect(requirements.compareDocumentPosition(firstCall) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(requirements.querySelectorAll("[data-doc-state]").length).toBeGreaterThan(0);
    expect(requirements.querySelector("[data-referral-state]")).not.toBeNull();

    // Try Next: alternate routes, then a fallback after a dead end.
    const tryNext = main.querySelector("[data-try-next]")!;
    expect(tryNext.querySelector('a[href="tel:211"]')).not.toBeNull();
    act(() => buttonByText("Wrong number").click());
    await settle(10);
    const fallback = main.querySelector("[data-try-next-fallback]")!;
    expect(fallback.textContent).toContain("not with you");
    expect(fallback.querySelector('a[href="tel:211"]')).not.toBeNull();

    // No retired score anywhere on the client view.
    expect(container.textContent).not.toMatch(RETIRED_FIELD_PATTERN);

    let results!: axe.AxeResults;
    await act(async () => { results = await axe.run(container, AXE_OPTIONS); });
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  }, 20000);

  it("shares a plain-text next-step summary with no personal details", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
    await renderAndOpenFirstResult();
    act(() => buttonByText("Share next steps").click());
    await settle(20);
    const text = (writeText.mock.calls[0] as unknown as [string])[0];
    expect(text).toMatch(/^Service: /);
    expect(text).toMatch(/Papers: /);
    expect(text).toMatch(/Next step: /);
    expect(text).toMatch(/A listing does not guarantee service\./);
  }, 20000);

  it("renders the new detail sections in Spanish", async () => {
    sessionStorage.setItem("zipshift.language", JSON.stringify("es"));
    await renderAndOpenFirstResult("Ver todo");
    const main = container.querySelector("main")!;
    expect(main.textContent).toContain("Antes de llamar o ir");
    expect(main.textContent).toContain("Otras formas de llegar");
    expect(main.textContent).toContain("Datos de muestra — no revisados por personal");
    expect(main.textContent).toContain("Puede estar desactualizado");
  }, 20000);
});

describe("retired features stay out of the client view (brief (e)2, (e)3)", () => {
  const clientSources = ["../pages/Home.tsx", "../components/ClientDirectory.tsx", "../components/GuidedAccess.tsx", "../components/ZipShiftMap.tsx", "../components/CountyResourceDirectory.tsx", "../components/ClientQuickGuideModal.tsx", "../components/ReferralDestinationFlow.tsx", "../components/IntakeFormFlow.tsx"];

  it("never shows or ranks by the retired score, and has no adaptive branch", () => {
    for (const path of clientSources) {
      const source = readSource(path);
      const code = source.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(code, path).not.toMatch(RETIRED_FIELD_PATTERN);
    }
    for (const record of providers as Array<Record<string, unknown>>) expect(record).not.toHaveProperty(RETIRED_SCORE_COLUMN);
  });

  it("keeps uploads out of the client intake path", () => {
    const intake = readSource("../components/IntakeFormFlow.tsx");
    expect(intake).not.toMatch(/Upload any documents/);
    expect(intake).not.toMatch(/type="file"/);
  });
});
