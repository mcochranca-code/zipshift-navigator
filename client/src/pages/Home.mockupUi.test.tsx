// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Home from "./Home";
import ReferralDestinationFlow from "../components/ReferralDestinationFlow";
import { LiveAnnouncer, SkipLink } from "../lib/a11y";
import type { Provider } from "../components/ZipShiftMap";
import demoProviders from "../data/providers.json";

const AXE_OPTIONS: axe.RunOptions = { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } };

let container: HTMLDivElement;
let root: Root;

async function settle(ms = 0) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

function buttonByText(label: string) {
  const button = Array.from(container.querySelectorAll("button")).find((candidate) => candidate.textContent?.replace(/\s+/g, " ").trim() === label);
  if (!button) throw new Error(`Button not found: ${label}`);
  return button as HTMLButtonElement;
}

function place(id: string, overrides: Partial<Provider & { source: string; last_verified: string }> = {}): Provider {
  return {
    record_id: id, org_name: `Place ${id}`, program_name: "Program", city: "Modesto", service_category: "Behavioral Health / Crisis",
    phone: "(209) 555-0100", website: "", address: "1 Main St, Modesto, CA 95354", hours: "Mon-Fri 8:00 AM - 5:00 PM",
    walk_in_allowed: "", referral_required: "", documents_required: [], document_alternatives: [], language_access: "", ada_access: "",
    pets_policy: "", partners_policy: "", capacity_status: "Open", waitlist_status: "None", verification_status: "", qr_record_id: id,
    transit_feasibility: "", service_node_cluster: "", referral_sources: "", lat: 37.64, lng: -120.99,
    ...overrides,
  } as Provider;
}

const PLACES = [
  place("A", { org_name: "Sunrise Community Health Center", source: "sample data" }),
  place("B", { org_name: "Food Bank of Stanislaus", service_category: "Food / Pantry" }),
  place("C", { org_name: "Full House Shelter", service_category: "Behavioral Health", capacity_status: "Full" }),
  place("D", { org_name: "Haven Women's Center", service_category: "Domestic Violence Shelter" }),
];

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
  delete document.documentElement.dataset.theme;
});

describe("mockup home (a4)", () => {
  it("shows the tiles, the trust banner and the 5-tab bar, and switches blue/green with GreenBook", async () => {
    act(() => root.render(<><SkipLink /><LiveAnnouncer /><Home /></>));
    await settle(2300);
    await settle(30);

    expect(document.documentElement.dataset.theme).toBe("blue");
    expect(container.querySelector("[data-home-hero] h1")!.textContent).toContain("ZipShift");
    const tiles = Array.from(container.querySelectorAll<HTMLButtonElement>("button[data-tile]")).map((tile) => tile.dataset.tile);
    expect(tiles).toEqual(["search", "map", "greenbook", "aor", "saved"]);
    expect(container.querySelector("[data-trust-banner]")!.textContent).toContain("Information you can check.");
    expect(container.querySelector("button[data-end-session]")!.getAttribute("aria-label")).toBe("End session and clear this phone");

    const nav = container.querySelector('nav[aria-label="Primary"]')!;
    expect(Array.from(nav.querySelectorAll("button")).map((button) => button.textContent)).toEqual(["Home", "Search", "Map", "GreenBook", "Saved"]);
    expect(nav.querySelector('[aria-current="page"]')!.textContent).toBe("Home");

    const results = await axe.run(container, AXE_OPTIONS);
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);

    act(() => nav.querySelector<HTMLButtonElement>('[data-tab="greenbook"]')!.click());
    await settle(30);
    expect(document.documentElement.dataset.theme).toBe("green");
    expect(container.querySelector('[data-section="greenbook"] h1')!.textContent).toBe("GreenBook");
    expect(container.querySelector('nav[aria-label="Primary"] [aria-current="page"]')!.textContent).toBe("GreenBook");

    act(() => container.querySelector<HTMLButtonElement>('nav[aria-label="Primary"] [data-tab="home"]')!.click());
    await settle(30);
    expect(document.documentElement.dataset.theme).toBe("blue");
  }, 20000);

  it("uses Spanish for the new home copy", async () => {
    localStorage.setItem("zipshift.language", JSON.stringify("es"));
    sessionStorage.setItem("zipshift.language", JSON.stringify("es"));
    act(() => root.render(<><SkipLink /><LiveAnnouncer /><Home /></>));
    await settle(2300);
    await settle(30);
    const nav = container.querySelector('nav[aria-label="Navegación principal"]')!;
    expect(container.querySelector("[data-home-hero]")!.textContent).toContain("NAVEGADOR");
    expect(container.querySelector('button[data-tile="aor"]')!.textContent).toContain("Comentarios AOR");
    expect(Array.from(nav.querySelectorAll("button")).map((button) => button.textContent)).toEqual(["Inicio", "Buscar", "Mapa", "GreenBook", "Guardados"]);
  }, 20000);
});

describe("referral destination flow (g.jpg)", () => {
  const renderFlow = (props: Partial<React.ComponentProps<typeof ReferralDestinationFlow>> = {}) => {
    const onConfirm = vi.fn();
    act(() => root.render(<ReferralDestinationFlow providers={PLACES} requestedService="Mental Health" distanceFor={(p) => (p.record_id === "A" ? "0.8 mi" : null)} onBack={() => undefined} onConfirm={onConfirm} {...props} />));
    return onConfirm;
  };

  it("has a step header with help, radio cards with distance, and a fixed Back/Continue footer", async () => {
    renderFlow();
    expect(container.querySelector("h1")!.textContent).toBe("Where to send it");
    expect(container.querySelector("[data-step-label]")!.textContent).toBe("Step 2 of 3");
    const help = container.querySelector<HTMLButtonElement>('button[aria-label="Help"]')!;
    expect(help.getAttribute("aria-expanded")).toBe("false");
    act(() => help.click());
    expect(help.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector('[role="region"][aria-label="Help with this step"]')).not.toBeNull();

    const radios = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="radio"]'));
    expect(radios.map((radio) => radio.value)).toEqual(["A", "B", "C"]); // the DV listing is never offered
    expect(container.textContent).not.toContain("Haven Women's Center");
    expect(container.querySelector(".zs-radio-card__meta")!.textContent).toBe("0.8 mi");
    expect(container.querySelector("fieldset legend")!.textContent).toBe("Places you can send the request to");

    const footer = container.querySelector("[data-flow-footer]")!;
    expect(footer.textContent).toContain("Back");
    expect(buttonByText("Continue").disabled).toBe(true);

    const results = await axe.run(container, AXE_OPTIONS);
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);

    act(() => radios[0].click());
    expect(buttonByText("Continue").disabled).toBe(false);
    act(() => buttonByText("Continue").click());
    expect(container.textContent).toContain("You selected");
    expect(container.querySelector("[data-selected-detail] [data-provenance]")!.textContent).toContain("Sample data — not checked by staff");
    expect(container.querySelector("[data-stale-label]")!.textContent).toBe("May be out of date");
  });

  it("shows the unavailable and not-offered states", () => {
    renderFlow();
    act(() => container.querySelector<HTMLInputElement>('input[value="C"]')!.click());
    act(() => buttonByText("Continue").click());
    expect(container.querySelector('[data-flow-state="unavailable"] h2')!.textContent).toBe("This place is not taking new requests");
    act(() => buttonByText("Choose another place").click());
    act(() => container.querySelector<HTMLInputElement>('input[value="B"]')!.click());
    act(() => buttonByText("Continue").click());
    expect(container.querySelector('[data-flow-state="not-offered"] h2')!.textContent).toBe("Service not offered");
    expect(container.textContent).toContain("Mental Health");
  });

  it("filters with category chips, shows an empty state, and keeps the hotline card for safety searches", () => {
    renderFlow();
    act(() => buttonByText("Food").click());
    expect(Array.from(container.querySelectorAll<HTMLInputElement>('input[type="radio"]')).map((radio) => radio.value)).toEqual(["B"]);
    const search = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => { setValue.call(search, "zzzz"); search.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(container.querySelector('[data-flow-state="empty"] h2')!.textContent).toBe("No places found");
    act(() => buttonByText("Clear search").click());
    act(() => { setValue.call(search, "domestic violence"); search.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(container.textContent).toContain("1-800-799-7233");
  });

  it("saves for later in this session only and shows a next-steps checklist", () => {
    renderFlow();
    act(() => container.querySelector<HTMLInputElement>('input[value="A"]')!.click());
    act(() => buttonByText("Continue").click());
    act(() => buttonByText("Save for later").click());
    expect(container.querySelector("[data-flow-success] h2")!.textContent).toBe("Saved for later");
    expect(container.querySelectorAll("[data-flow-success] ul li").length).toBe(3);
    expect(Object.keys(localStorage).filter((key) => key.includes("referral"))).toEqual([]);
    expect(Object.keys(sessionStorage).some((key) => key.includes("referral-draft"))).toBe(true);
  });

  it("confirms the destination and hands it back", () => {
    const onConfirm = renderFlow();
    act(() => container.querySelector<HTMLInputElement>('input[value="A"]')!.click());
    act(() => buttonByText("Continue").click());
    act(() => buttonByText("Continue").click());
    expect(container.textContent).toContain("Send the request here?");
    act(() => buttonByText("Yes, continue").click());
    expect(buttonByText("Save and continue").disabled).toBe(true);
    act(() => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    act(() => buttonByText("Save and continue").click());
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm.mock.calls[0][0].record_id).toBe("A");
  });

  it("renders in Spanish", () => {
    renderFlow({ language: "es" });
    expect(container.querySelector("h1")!.textContent).toBe("A dónde enviarla");
    expect(container.querySelector("[data-step-label]")!.textContent).toBe("Paso 2 de 3");
    expect(buttonByText("Continuar").disabled).toBe(true);
    expect(buttonByText("Atrás")).toBeTruthy();
  });
});
