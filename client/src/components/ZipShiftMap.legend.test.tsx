// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ZipShiftMap, { MAP_COPY, type Provider } from "./ZipShiftMap";
import { REMEMBER_KEY, SESSION_KEYS } from "../lib/sessionStore";

const AXE_OPTIONS: axe.RunOptions = { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } };

const provider: Provider = {
  record_id: "p1", org_name: "Modesto Food Hub", program_name: "Pantry", city: "Modesto", service_category: "Benefits / Food Assistance", phone: "209-555-0100", website: "", address: "100 Main St, Modesto, CA 95354", hours: "9-5", walk_in_allowed: "yes", referral_required: "no", documents_required: [], document_alternatives: [], language_access: "", ada_access: "", pets_policy: "", partners_policy: "", capacity_status: "", waitlist_status: "", verification_status: "verified", verification_date: "", qr_record_id: "", transit_feasibility: "", service_node_cluster: "", referral_sources: "", lat: 37.64, lng: -120.99,
};

let container: HTMLDivElement;
let root: Root;

function render(ui: React.ReactNode) {
  act(() => root.render(ui));
}

async function settle() {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

const toggle = () => container.querySelector<HTMLButtonElement>(".zs-map-legend-toggle")!;
const legendBody = () => container.querySelector<HTMLUListElement>(".zs-map-legend ul")!;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  sessionStorage.clear();
  localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  if (!window.matchMedia) {
    Object.defineProperty(window, "matchMedia", { configurable: true, value: (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }) });
  }
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe("ZipShiftMap map key hide/show", () => {
  it("is a real button wired to the key with aria-expanded and aria-controls", async () => {
    render(<ZipShiftMap providers={[provider]} selectedCity="all" onProviderSelect={() => undefined} />);
    await settle();
    const button = toggle();
    expect(button.tagName).toBe("BUTTON");
    expect(button.getAttribute("type")).toBe("button");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(button.textContent).toContain("Hide map key");
    expect(button.getAttribute("aria-controls")).toBe(legendBody().id);
    expect(legendBody().hidden).toBe(false);
    expect(container.querySelector(".zs-map-legend")?.textContent).toContain("Resource types");
  });

  it("hides and shows the key on activation (click, Enter and Space all fire click on a native button)", async () => {
    render(<ZipShiftMap providers={[provider]} selectedCity="all" onProviderSelect={() => undefined} />);
    await settle();
    act(() => toggle().click());
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(toggle().textContent).toContain("Show map key");
    expect(legendBody().hidden).toBe(true);
    expect(container.querySelector(".zs-map-legend")?.textContent).not.toContain("Resource types");
    // Focus stays on the toggle so keyboard users can reopen it right away.
    toggle().focus();
    act(() => toggle().click());
    expect(document.activeElement).toBe(toggle());
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(legendBody().hidden).toBe(false);
  });

  it("uses Spanish labels", async () => {
    render(<ZipShiftMap providers={[provider]} selectedCity="all" onProviderSelect={() => undefined} language="es" />);
    await settle();
    expect(toggle().textContent).toContain(MAP_COPY.es.hideKey);
    act(() => toggle().click());
    expect(toggle().textContent).toContain(MAP_COPY.es.showKey);
    expect(MAP_COPY.es.hideKey).not.toBe(MAP_COPY.en.hideKey);
    expect(Object.keys(MAP_COPY.es).sort()).toEqual(Object.keys(MAP_COPY.en).sort());
  });

  it("remembers the choice for the session, and on the device when the visitor opted in", async () => {
    render(<ZipShiftMap providers={[provider]} selectedCity="all" onProviderSelect={() => undefined} />);
    await settle();
    act(() => toggle().click());
    expect(sessionStorage.getItem(SESSION_KEYS.mapLegendHidden)).toBe("true");
    expect(localStorage.getItem(SESSION_KEYS.mapLegendHidden)).toBeNull();

    // A fresh mount (new page in the same tab) starts hidden.
    act(() => root.unmount());
    root = createRoot(container);
    render(<ZipShiftMap providers={[provider]} selectedCity="all" onProviderSelect={() => undefined} />);
    await settle();
    expect(toggle().getAttribute("aria-expanded")).toBe("false");

    // Showing it again clears the stored value.
    act(() => toggle().click());
    expect(sessionStorage.getItem(SESSION_KEYS.mapLegendHidden)).toBeNull();

    // With "remember on this device" on, the choice is kept on the device.
    localStorage.setItem(REMEMBER_KEY, "true");
    act(() => toggle().click());
    expect(localStorage.getItem(SESSION_KEYS.mapLegendHidden)).toBe("true");
  });

  it("has no axe violations open or closed", async () => {
    render(<ZipShiftMap providers={[provider]} selectedCity="all" onProviderSelect={() => undefined} />);
    await settle();
    const legend = container.querySelector(".zs-map-legend")!;
    expect((await axe.run(legend, AXE_OPTIONS)).violations.map((v) => v.id)).toEqual([]);
    act(() => toggle().click());
    expect((await axe.run(legend, AXE_OPTIONS)).violations.map((v) => v.id)).toEqual([]);
  });
});
