// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "./Home";
import IntakeFormFlow from "../components/IntakeFormFlow";
import { LiveAnnouncer, SkipLink } from "../lib/a11y";
import demoProviders from "../data/providers.json";

// Client phase B: (c)5 referral lookup screen, (c)7 step tracker on listings, (c)8 Spanish intake,
// (c)9 offline banner, Privacy 5 safe display.

let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn>;

async function settle(ms = 0) {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
}
function buttonByText(label: string) {
  const button = Array.from(container.querySelectorAll("button")).find((candidate) => candidate.textContent?.replace(/\s+/g, " ").trim() === label);
  if (!button) throw new Error(`Button not found: ${label}`);
  return button as HTMLButtonElement;
}
function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => { setter.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}
async function renderHome() {
  act(() => root.render(<><SkipLink /><LiveAnnouncer /><Home /></>));
  await settle(2400);
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  container.id = "root";
  document.body.appendChild(container);
  root = createRoot(container);
  fetchMock = vi.fn((url: string) => {
    if (String(url) === "/api/providers") return Promise.resolve(new Response(JSON.stringify(demoProviders), { status: 200, headers: { "content-type": "application/json" } }));
    if (String(url).startsWith("/api/referrals/status/")) return Promise.resolve(new Response(JSON.stringify({ status: "in_progress", lastUpdated: "2026-12-07" }), { status: 200, headers: { "content-type": "application/json" } }));
    return Promise.resolve(new Response(JSON.stringify({}), { status: 401, headers: { "content-type": "application/json" } }));
  });
  vi.stubGlobal("fetch", fetchMock);
  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", { configurable: true, value: (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }) });
  }
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("safe display (Privacy 5)", () => {
  it("never lists domestic-violence sites and shows the hotline-only card for a safety search", async () => {
    await renderHome();
    act(() => buttonByText("View all").click());
    await settle(30);
    expect(container.textContent).not.toMatch(/Haven/i);
    const search = container.querySelector<HTMLInputElement>('main input[type="search"]')!;
    typeInto(search, "domestic violence");
    await settle(20);
    const card = container.querySelector("[data-dv-hotline]")!;
    expect(card).toBeTruthy();
    expect(card.textContent).toContain("1-800-799-7233");
    expect(card.textContent).toMatch(/START.*88788/);
    expect(card.querySelector('a[href="tel:18007997233"]')).toBeTruthy();
    expect(card.textContent).not.toMatch(/\d+ \w+ (Street|St|Ave)/);
    expect(container.querySelectorAll("button[data-result-card]")).toHaveLength(0);
  });
});

describe("check my referral (c)5", () => {
  it("is reachable from home and shows only a coarse status", async () => {
    await renderHome();
    act(() => container.querySelector<HTMLButtonElement>("[data-open-referral-status]")!.click());
    await settle(20);
    const input = container.querySelector<HTMLInputElement>("#zs-referral-code")!;
    typeInto(input, "case-2026-1a2b3c");
    await act(async () => { input.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); await new Promise((resolve) => setTimeout(resolve, 10)); });
    expect(fetchMock).toHaveBeenCalledWith("/api/referrals/status/CASE-2026-1A2B3C", expect.objectContaining({ credentials: "omit" }));
    const result = container.querySelector("[data-referral-result]")!;
    expect(result.getAttribute("data-referral-result")).toBe("in_progress");
    expect(result.textContent).toContain("Someone is working on it");
    expect(container.textContent).toMatch(/partner office or shelter, or call 211/);
    expect(result.textContent).not.toMatch(/Ana|note|provider/i);
  });
});

describe("step tracker on a listing (c)7", () => {
  it("appears on resource detail and keeps steps in this session only", async () => {
    await renderHome();
    act(() => buttonByText("View all").click());
    await settle(30);
    act(() => container.querySelector<HTMLButtonElement>("button[data-result-card]")!.click());
    await settle(30);
    act(() => container.querySelector<HTMLButtonElement>('[data-step-kind="went"]')!.click());
    expect(container.querySelector("[data-step-list]")!.textContent).toContain("I went there");
    expect(sessionStorage.getItem("zipshift.steps.session")).toContain('"went"');
    expect(localStorage.getItem("zipshift.steps.session")).toBeNull();
  });
});

describe("offline (c)9", () => {
  it("shows 'You're offline, showing listings as of <date>'", async () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    await renderHome();
    const banner = container.querySelector("[data-offline-banner]")!;
    expect(banner).toBeTruthy();
    expect(banner.textContent).toMatch(/^You're offline, showing listings as of [A-Z][a-z]+ \d{1,2}, \d{4}\.$/);
  });
});

describe("Spanish intake (c)8", () => {
  it("renders every intake step in Spanish", async () => {
    act(() => root.render(<IntakeFormFlow language="es" onBack={() => undefined} onSubmit={() => undefined} />));
    expect(container.textContent).toContain("Pedir ayuda");
    expect(container.textContent).toContain("Nombre o apodo");
    expect(container.textContent).not.toMatch(/Personal Information|Intake Form|First name or nickname/);
    typeInto(container.querySelector<HTMLInputElement>("#intake-first-name")!, "Ana");
    act(() => buttonByText("Siguiente").click());
    expect(container.textContent).toContain("¿Con qué necesita ayuda?");
    expect(container.textContent).toContain("Un lugar para quedarse esta noche");
    act(() => (container.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    act(() => buttonByText("Siguiente").click());
    expect(container.textContent).toContain("No suba nada");
    act(() => buttonByText("Siguiente").click());
    expect(container.textContent).toContain("Privacidad y consentimiento");
    expect(container.textContent).toContain("Sin teléfono");
    expect(container.textContent).not.toMatch(/Accessibility Needs|Location Privacy|I consent/);
  });
});
