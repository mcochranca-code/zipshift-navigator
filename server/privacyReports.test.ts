import { describe, expect, it } from "vitest";
import { buildFieldTestReport, buildSummaryReport, buildZipDemandReport } from "./privacyReports";

const DAY = 24 * 60 * 60 * 1000;

describe("report builders suppress cells of 1–10 (spec §6, PR 1)", () => {
  it("summary: suppresses small status cells and the cells they could be derived from, with no retired score", () => {
    const report = buildSummaryReport({
      caseStatusCounts: [{ status: "new", count: 4 }, { status: "in_progress", count: 30 }, { status: "completed", count: 20 }],
      directory: { total: 30, verified: 2 },
      eventCounts: [{ eventType: "CONTACT_WEBFORM_SUBMIT", count: 54 }, { eventType: "ACCESS_OUTCOME_RECORDED", count: 3 }],
    });
    expect(report.minimumCellSize).toBe(11);
    expect(report.byStatus.new).toBeNull();
    // Complementary: the next-smallest visible status is hidden too, so total − visible ≠ "new".
    expect(report.byStatus.completed).toBeNull();
    expect(report.byStatus.in_progress).toBe(30);
    expect(report.summary.totalCases).toBe(54);
    expect(report.summary.openCases).toBeNull();
    expect(report.summary.completedCases).toBeNull();
    expect(report.summary.completionRate).toBeNull();
    expect(report.events.find((event) => event.eventType === "ACCESS_OUTCOME_RECORDED")).toMatchObject({ count: null, suppressed: true });
    expect(report.events.find((event) => event.eventType === "CONTACT_WEBFORM_SUBMIT")).toMatchObject({ count: 54, suppressed: false });
    expect(Object.keys(report.summary)).not.toContain("averageScore");
    expect(JSON.stringify(report)).not.toMatch(/average/i);
  });

  it("summary: shows reportable values unchanged", () => {
    const report = buildSummaryReport({ caseStatusCounts: [{ status: "new", count: 20 }, { status: "completed", count: 20 }], directory: { total: 0, verified: 0 }, eventCounts: [] });
    expect(report.summary).toMatchObject({ totalCases: 40, openCases: 20, completedCases: 20, completionRate: 50 });
  });

  it("field-test: suppresses small event counts, participants, small days (with a complementary day) and rates on them", () => {
    const nowMs = Date.UTC(2026, 11, 9, 12);
    const periodStart = nowMs - 30 * DAY;
    const day = (offset: number) => nowMs - offset * DAY;
    const eventTimes = [
      ...Array.from({ length: 3 }, () => ({ eventType: "guided_start", createdAt: day(1) })),
      ...Array.from({ length: 20 }, () => ({ eventType: "guided_start", createdAt: day(2) })),
      ...Array.from({ length: 15 }, () => ({ eventType: "guided_start", createdAt: day(3) })),
      ...Array.from({ length: 2 }, () => ({ eventType: "guided_completion", createdAt: day(2) })),
    ];
    const report = buildFieldTestReport({
      periodDays: 30,
      periodStart,
      nowMs,
      eventCounts: [{ eventType: "guided_start", count: 38, participants: 7 }, { eventType: "guided_completion", count: 2, participants: 2 }],
      eventTimes,
    });
    const start = report.events.find((event) => event.eventType === "guided_start")!;
    expect(start).toMatchObject({ count: 38, participants: null, suppressed: true });
    expect(report.events.find((event) => event.eventType === "guided_completion")).toMatchObject({ count: null, participants: null });
    expect(report.rates.completion).toBeNull();
    const byDate = Object.fromEntries(report.history.map((point) => [point.date, point]));
    const iso = (offset: number) => new Date(day(offset)).toISOString().slice(0, 10);
    expect(byDate[iso(1)].guidedStart).toBeNull();
    // The 38 total is shown, so the smallest other day (15) is hidden as well.
    expect(byDate[iso(3)].guidedStart).toBeNull();
    expect(byDate[iso(2)].guidedStart).toBe(20);
    expect(byDate[iso(2)].guidedCompletion).toBeNull();
    expect(byDate[iso(2)].completionRate).toBeNull();
    expect(report.history.every((point) => point.guidedStart === null || point.guidedStart === 0 || point.guidedStart >= 11)).toBe(true);
  });

  it("zip-demand: suppresses ZIP counts of 1–10 (minimum cohort 11, up from 3)", () => {
    const report = buildZipDemandReport([{ zipCode: "95354", count: 3 }, { zipCode: "95380", count: 10 }, { zipCode: "95350", count: 42 }]);
    expect(report.minimumCohort).toBe(11);
    expect(report.demand).toEqual([
      { zipCode: "95350", searchCount: 42, suppressed: false },
      { zipCode: "95354", searchCount: null, suppressed: true },
      { zipCode: "95380", searchCount: null, suppressed: true },
    ]);
  });
});
