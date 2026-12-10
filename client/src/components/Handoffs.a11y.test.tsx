// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PartnerAckPage from "./PartnerAckPage";
import HandoffClosureReportPanel from "./HandoffClosureReportPanel";
import { buildHandoffClosureReport } from "../../../server/handoffReports";

const AXE_OPTIONS: axe.RunOptions = { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } };
let container: HTMLDivElement;
let root: Root;

async function settle(ms = 0) {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
}
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const referral = { referralCode: "CASE-2026-00AB12", serviceRequested: "Housing", sendingAgency: "Program Agency", state: "Sent", expiresAt: Date.now() + 86_400_000, actions: ["acknowledge", "accept", "decline"], declineReasons: ["capacity", "eligibility", "not_our_service", "could_not_reach", "client_declined", "other"], note: "Sign in to ZipShift to open the referral packet. This link works once." };

describe("PartnerAckPage (/?ack=)", () => {
  it("shows the code, service and sending agency, needs a reason to decline, and posts the action", async () => {
    const fetcher = vi.fn((_url: string, init?: RequestInit) => init?.method === "POST" ? json({ referral: { ...referral, state: "Accepted", actions: [] }, recorded: "Accepted" }) : json({ referral })) as unknown as typeof fetch;
    act(() => root.render(<PartnerAckPage token={"t".repeat(43)} fetcher={fetcher} />));
    await settle(10);
    expect(container.textContent).toContain("CASE-2026-00AB12");
    expect(container.textContent).toContain("Program Agency");
    expect(container.textContent).toContain("no client details");
    expect((await axe.run(container, AXE_OPTIONS)).violations.map((v) => v.id)).toEqual([]);

    const decline = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Decline")!;
    act(() => decline.click());
    await settle(5);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("reason");

    const accept = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Accept")!;
    act(() => accept.click());
    await settle(10);
    const post = (fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === "POST")!;
    expect(JSON.parse(String((post[1] as RequestInit).body))).toEqual({ action: "accept" });
    expect(container.querySelector('[role="status"]')?.textContent).toContain("This link has now been used");
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });

  it("explains a spent or expired link", async () => {
    const fetcher = vi.fn(() => json({ error: "This link has already been used or has expired. Ask the sender for a new one.", code: "ack_link_spent" }, 410)) as unknown as typeof fetch;
    act(() => root.render(<PartnerAckPage token={"t".repeat(43)} fetcher={fetcher} />));
    await settle(10);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("already been used or has expired");
  });
});

describe("HandoffClosureReportPanel (CA-510)", () => {
  it("labels codes provisional, suppresses small cells, and shows the HHAP figure as context only", async () => {
    const report = buildHandoffClosureReport(Array.from({ length: 4 }, () => ({ state: "sent", closedFrom: null, withdrawnBy: null, researchCode: "warm", serviceCategory: "Housing", sentAt: 1, acceptedAt: null, serviceStartedAt: null }) as never), { from: "2026-01", to: "2026-12" });
    const fetcher = vi.fn(() => json({ scope: "program", report, methodology: "Counts from 1 to 10 are suppressed." })) as unknown as typeof fetch;
    act(() => root.render(<HandoffClosureReportPanel fetcher={fetcher} />));
    await settle(10);
    expect(container.textContent).toContain("Provisional code");
    expect(container.textContent).toContain("<11");
    const context = container.querySelector('aside[aria-label="Context only"]')!;
    expect(context.textContent).toMatch(/not a referral rate/i);
    expect(container.textContent).toMatch(/informatics-based intervention strategy/);
    expect(container.textContent).not.toMatch(/improve/i);
    expect((await axe.run(container, AXE_OPTIONS)).violations.map((v) => v.id)).toEqual([]);
  });
});
