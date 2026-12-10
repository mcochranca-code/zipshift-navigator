import { describe, expect, it } from "vitest";
import { MIN_CELL_SIZE } from "../shared/smallCells";
import { buildHandoffClosureReport, handoffClosureReportToCsv, parseReportPeriod, type HandoffReportRow } from "./handoffReports";

/** Addendum M-2: CE/HMIS closure-code aggregate shaped for a CA-510 comparison, suppressed. */
const period = { from: "2026-01", to: "2026-12" };
const make = (count: number, row: Partial<HandoffReportRow>): HandoffReportRow[] =>
  Array.from({ length: count }, () => ({ state: "sent", closedFrom: null, withdrawnBy: null, researchCode: "warm", serviceCategory: "Housing", sentAt: 1, acceptedAt: null, serviceStartedAt: null, ...row }) as HandoffReportRow);

describe("handoff closure report (CA-510 shape)", () => {
  it("shows counts at or above the threshold and the descriptive proportions", () => {
    const rows = [
      ...make(20, { state: "service_started", acceptedAt: 2, serviceStartedAt: 3 }),
      ...make(15, { state: "declined", closedFrom: null }),
      ...make(15, { state: "accepted", acceptedAt: 2 }),
    ];
    const report = buildHandoffClosureReport(rows, period);
    expect(report.cocCode).toBe("CA-510");
    expect(report.funnel.referralSent).toEqual({ value: 50, suppressed: false });
    expect(report.funnel.referralAccepted).toEqual({ value: 35, suppressed: false });
    expect(report.funnel.serviceBegun).toEqual({ value: 20, suppressed: false });
    expect(report.outcomes.service_begun.value).toBe(20);
    expect(report.hudReferralResult.client_accepted).toEqual(report.outcomes.service_begun);
    expect(report.proportions.serviceBegunOfSentPct).toBe(40);
    expect(report.reliabilityStatus).toBe("provisional");
  });

  it("suppresses cells of 1–10, with complementary suppression, and the same value everywhere it appears", () => {
    const rows = [
      ...make(4, { state: "service_started", acceptedAt: 2, serviceStartedAt: 3 }),
      ...make(30, { state: "declined" }),
      ...make(12, { state: "dead_end", acceptedAt: 2 }),
    ];
    const report = buildHandoffClosureReport(rows, period);
    expect(report.outcomes.service_begun).toEqual({ value: null, suppressed: true });
    expect(report.funnel.serviceBegun.suppressed).toBe(true);
    expect(report.hudReferralResult.client_accepted.suppressed).toBe(true);
    // One hidden cell next to a shown total: a second cell is hidden so it cannot be subtracted back.
    const hidden = Object.values(report.outcomes).filter((cell) => cell.suppressed).length;
    expect(hidden).toBeGreaterThanOrEqual(2);
    expect(report.proportions.serviceBegunOfSentPct).toBeNull();
    for (const cell of [...Object.values(report.outcomes), ...Object.values(report.funnel)]) {
      if (!cell.suppressed) expect(cell.value === 0 || (cell.value as number) >= MIN_CELL_SIZE).toBe(true);
    }
  });

  it("CSV carries reliability_status on every row, a provisional note, and the HHAP proxy as context only", () => {
    const report = buildHandoffClosureReport(make(3, {}), period);
    const csv = handoffClosureReportToCsv(report);
    const lines = csv.split("\n");
    expect(lines[0]).toContain("reliability_status");
    for (const line of lines.slice(1)) expect(line).toContain('"provisional"');
    expect(csv).toMatch(/Provisional code/);
    const context = lines.find((line) => line.includes("hhap_proxy_context"))!;
    // The value column is empty: the proxy can never be read as a rate.
    expect(context).toContain('"context","hhap_proxy_context","",');
    expect(context).toMatch(/not a referral rate/i);
    expect(csv).toContain(`<${MIN_CELL_SIZE}`);
    expect(csv).not.toMatch(/HSAI|improved access|improves access/i);
    expect(csv).toMatch(/informatics-based intervention strategy/);
  });

  it("validates the period", () => {
    expect(parseReportPeriod({ from: "2026-13", to: "2026-12" }, Date.now()).ok).toBe(false);
    expect(parseReportPeriod({ from: "2026-06", to: "2026-01" }, Date.now()).ok).toBe(false);
    expect(parseReportPeriod({ from: "2020-01", to: "2026-01" }, Date.now()).ok).toBe(false);
    const ok = parseReportPeriod({}, Date.UTC(2026, 11, 10));
    expect(ok.ok && [ok.from, ok.to]).toEqual(["2026-01", "2026-12"]);
  });
});
