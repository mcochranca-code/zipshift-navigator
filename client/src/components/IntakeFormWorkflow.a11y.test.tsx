// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import IntakeFormWorkflow, { INTAKE_FLOW_COPY } from "./IntakeFormWorkflow";
import { intakeManifest } from "../../../shared/intakeForms";

const AXE_OPTIONS: axe.RunOptions = { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } };
let container: HTMLDivElement;
let root: Root;
const manifest = intakeManifest("caloms-admission")!;
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
async function settle(ms = 0) { await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); }); }

const session = { id: "session-1", packetId: null, packetFormId: "form-caloms", formSlug: "caloms-admission", title: "CalOMS Treatment Admission", status: "draft", version: 0, filledFields: 0, careDocumentId: null, completedFileId: null, handoffId: null, signatures: [] };
let calls: Array<{ url: string; init?: RequestInit }> = [];

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  calls = [];
  // jsdom has no canvas; SignatureCanvas only needs getContext to exist.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.includes("/manifest")) return json({ form: { id: "form-caloms", title: "CalOMS Treatment Admission", storageUrl: "/forms/intake/01_CalOMS_Admission.pdf" }, manifest });
    if (url.endsWith("/intake-forms") && init?.method === "POST") return json({ session }, 201);
    if (url.endsWith("/submit")) return json({ careDocumentId: "doc-1" }, 201);
    if (url.includes("/api/care-portal/intake-forms/session-1") && init?.method === "PATCH") return json({ version: 1, filledFields: 1, rejected: [] });
    if (url.includes("/api/care-portal/intake-forms/session-1")) return json({ session, values: {} });
    return json({});
  }));
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("IntakeFormWorkflow", () => {
  it("has the same strings in English and Spanish", () => {
    expect(Object.keys(INTAKE_FLOW_COPY.es).sort()).toEqual(Object.keys(INTAKE_FLOW_COPY.en).sort());
    for (const value of Object.values(INTAKE_FLOW_COPY.es)) expect(value.trim().length).toBeGreaterThan(0);
  });

  it("renders the form's real fields in an accessible dialog, page by page, and goes to the signature step", async () => {
    const onClose = vi.fn();
    act(() => root.render(<IntakeFormWorkflow caseId="case-1" target={{ kind: "form", formId: "form-caloms" }} onClose={onClose} onMessage={() => undefined} onError={(message) => { throw new Error(message); }} language="en" />));
    await settle(20);
    const dialog = container.querySelector('[role="dialog"]')!;
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(document.getElementById(dialog.getAttribute("aria-labelledby")!)?.textContent).toBe("CalOMS Treatment Admission");
    // Page 1 of the real CalOMS form: client name, the race checkboxes, and the employment radio group.
    expect(container.textContent).toContain("Client name");
    expect(container.textContent).toContain("Current employment status");
    expect(container.querySelectorAll('input[type="radio"]').length).toBeGreaterThan(3);
    expect(container.textContent).not.toContain("Patient signature / typed name");
    expect((await axe.run(container, AXE_OPTIONS)).violations.map((violation) => violation.id)).toEqual([]);

    const name = Array.from(container.querySelectorAll("label")).find((label) => label.textContent?.startsWith("Client name"))!.querySelector("input")!;
    act(() => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!; setter.call(name, "Test Person"); name.dispatchEvent(new Event("input", { bubbles: true })); });
    const next = Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes("Next page"))!;
    act(() => next.click());
    await settle(20);
    expect(container.textContent).toContain("Primary substance");
    const patch = calls.find((call) => call.init?.method === "PATCH")!;
    expect(JSON.parse(String(patch.init!.body)).values["01_CalOMS_Admission__client_name"]).toBe("Test Person");

    const review = Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes("Review and sign"))!;
    act(() => review.click());
    await settle(20);
    expect(container.textContent).toContain("Client / participant signs first");
    expect(container.querySelector("canvas")).not.toBeNull();
    expect((await axe.run(container, AXE_OPTIONS)).violations.map((violation) => violation.id)).toEqual([]);

    act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    await settle(5);
    expect(onClose).toHaveBeenCalled();
  });

  it("switches its own strings to Spanish", async () => {
    act(() => root.render(<IntakeFormWorkflow caseId="case-1" target={{ kind: "form", formId: "form-caloms" }} onClose={() => undefined} onMessage={() => undefined} onError={() => undefined} language="es" />));
    await settle(20);
    expect(container.textContent).toContain("Revisar y firmar");
    expect(container.textContent).toContain("Abrir el PDF oficial en blanco");
  });
});
