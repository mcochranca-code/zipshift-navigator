// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StepTracker from "../components/StepTracker";
import { STEP_LOG_KEY, addStep, clearSteps, readSteps, removeLastStep, selfReportBody, suggestedBarriers } from "./stepTracker";
import { REMEMBER_KEY, clearAllSessionData } from "./sessionStore";
import { ACCESS_BARRIERS } from "../../../shared/accessOutcomes";

// Brief (c)7: the route and step log is session-only, and the self-report is anonymous and structured.

function zipshiftKeys(store: Storage) {
  return Array.from({ length: store.length }, (_, index) => store.key(index)).filter((key): key is string => Boolean(key && key.startsWith("zipshift")));
}

beforeEach(() => { sessionStorage.clear(); localStorage.clear(); });

describe("step log storage", () => {
  it("stores steps in sessionStorage only, never localStorage", () => {
    addStep("PV-0001", "called");
    addStep("PV-0001", "blocked_requirement", "photo_id");
    expect(readSteps().map((step) => step.kind)).toEqual(["called", "blocked_requirement"]);
    expect(sessionStorage.getItem(STEP_LOG_KEY)).toBeTruthy();
    expect(zipshiftKeys(localStorage)).toEqual([]);
  });

  it("stays in sessionStorage even when 'remember on this device' is on", () => {
    localStorage.setItem(REMEMBER_KEY, "true");
    addStep("PV-0002", "went");
    expect(localStorage.getItem(STEP_LOG_KEY)).toBeNull();
    expect(zipshiftKeys(localStorage)).toEqual([REMEMBER_KEY]);
    expect(readSteps()).toHaveLength(1);
  });

  it("is wiped by End session", () => {
    addStep("PV-0001", "got_help");
    clearAllSessionData();
    expect(readSteps()).toEqual([]);
    expect(sessionStorage.getItem(STEP_LOG_KEY)).toBeNull();
  });

  it("keeps only coded steps (no free text) and drops anything tampered with", () => {
    sessionStorage.setItem(STEP_LOG_KEY, JSON.stringify([{ placeId: "PV-1", kind: "called", at: 1 }, { placeId: "PV-1", kind: "note", text: "my name is Ana", at: 2 }, { placeId: "PV-1", kind: "blocked_requirement", requirement: "my SSN", at: 3 }]));
    expect(readSteps()).toEqual([{ placeId: "PV-1", kind: "called", at: 1 }]);
    const step = addStep("PV-1", "turned_away", "photo_id");
    expect(step[step.length - 1]).toEqual({ placeId: "PV-1", kind: "turned_away", at: expect.any(Number) });
  });

  it("undo and clear work per place", () => {
    addStep("A", "called"); addStep("B", "went"); addStep("A", "redirected");
    expect(removeLastStep("A").map((step) => step.kind)).toEqual(["called", "went"]);
    expect(clearSteps("A").map((step) => step.placeId)).toEqual(["B"]);
  });

  it("suggests barrier codes and builds a self-report with no place, times, or text", () => {
    const steps = [addStep("A", "blocked_requirement", "photo_id")[0], ...addStep("A", "turned_away").slice(1)];
    expect(suggestedBarriers(steps)).toEqual(["no_id", "eligibility"]);
    const body = selfReportBody("not_easy", ["no_id", "made-up", "eligibility"]);
    expect(body).toEqual({ source: "step_tracker", accessRating: "not_easy", barriers: ["no_id", "eligibility"] });
    expect(Object.keys(body)).not.toContain("narrative");
    expect(ACCESS_BARRIERS).toHaveLength(13);
  });
});

describe("<StepTracker />", () => {
  let container: HTMLDivElement;
  let root: Root;
  const colors = { fg: "#111", subFg: "#555", borderColor: "#ddd", cardBg: "#fafafa" };
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

  it("logs steps, asks which requirement blocked, and sends an anonymous coded report", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 201 })));
    vi.stubGlobal("fetch", fetchMock);
    act(() => root.render(<StepTracker placeId="PV-0001" language="en" colors={colors} />));
    act(() => container.querySelector<HTMLButtonElement>('[data-step-kind="called"]')!.click());
    act(() => container.querySelector<HTMLButtonElement>('[data-step-kind="blocked_requirement"]')!.click());
    act(() => container.querySelector<HTMLButtonElement>('[data-step-requirement="proof_of_address"]')!.click());
    expect(container.querySelector("[data-step-list]")!.textContent).toMatch(/I called[\s\S]*They asked for something I didn't have: Proof of address/);
    expect(container.querySelector('[data-barrier="no_address"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelectorAll("[data-barrier]")).toHaveLength(13);
    expect(container.querySelector("[data-self-report] textarea, [data-self-report] input[type=text]")).toBeNull();
    act(() => Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "It was hard")!.click());
    await act(async () => { container.querySelector<HTMLButtonElement>("[data-send-self-report]")!.click(); await Promise.resolve(); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/feedback");
    expect(init.credentials).toBe("omit");
    expect(JSON.parse(String(init.body))).toEqual({ source: "step_tracker", accessRating: "not_easy", barriers: ["no_address"] });
    expect(zipshiftKeys(localStorage)).toEqual([]);
  });

  it("renders in Spanish", () => {
    act(() => root.render(<StepTracker placeId="PV-0001" language="es" colors={colors} />));
    expect(container.textContent).toContain("Anote sus pasos");
    expect(container.textContent).toContain("Me pidieron algo que no tenía");
  });
});
