import { MIN_CELL_SIZE, suppressCells, suppressCount, suppressRate, type SuppressedCount } from "../shared/smallCells";

/**
 * Report builders for the staff and research report routes (staff workflow spec §6, PR 1).
 *
 * Every count about people, cases, sessions or events goes through the shared
 * small-cell helper (shared/smallCells.ts): counts of 1–10 come back as null,
 * values they could be derived from are hidden too, and rates are hidden when
 * any count behind them is. The routes in server/index.ts only run the queries
 * and hand the rows to these functions.
 */

const value = (cell: SuppressedCount) => (cell.suppressed ? null : cell.value);

// ── /api/staff/reports/summary ──────────────────────────────────────────────

export type SummaryReportInput = {
  caseStatusCounts: Array<{ status: string; count: number }>;
  directory: { total: number; verified: number };
  eventCounts: Array<{ eventType: string; count: number }>;
};

const OPEN_STATUSES = ["new", "in_progress", "pending"] as const;

export function buildSummaryReport(input: SummaryReportInput, min = MIN_CELL_SIZE) {
  const statusCounts: Record<string, number> = {};
  for (const row of input.caseStatusCounts) statusCounts[String(row.status)] = (statusCounts[String(row.status)] || 0) + Number(row.count || 0);
  const status = suppressCells(statusCounts, { min });
  const rawTotal = Object.values(statusCounts).reduce((sum, count) => sum + count, 0);
  const cellFor = (name: string) => status.cells[name] ?? { value: 0, suppressed: false };
  // A sum of status cells is shown only when none of its parts is hidden; otherwise
  // the sum minus the visible parts would give the hidden one back.
  const openParts = OPEN_STATUSES.map(cellFor);
  const openCases = openParts.some((cell) => cell.suppressed) ? null : openParts.reduce((sum, cell) => sum + (cell.value ?? 0), 0);
  const completed = cellFor("completed");
  const events = input.eventCounts.map((row) => ({ eventType: row.eventType, ...suppressCount(Number(row.count || 0), min) }));
  return {
    minimumCellSize: min,
    summary: {
      totalCases: value(status.total),
      openCases,
      completedCases: value(completed),
      completionRate: completed.suppressed || status.total.suppressed ? null : suppressRate(statusCounts.completed || 0, rawTotal, min),
      // Directory figures count public listings, not people, so they are not cell-suppressed.
      totalDirectoryResources: Number(input.directory.total || 0),
      verifiedDirectoryResources: Number(input.directory.verified || 0),
    },
    byStatus: Object.fromEntries(Object.entries(status.cells).map(([name, cell]) => [name, value(cell)])) as Record<string, number | null>,
    events: events.map((event) => ({ eventType: event.eventType, count: event.value, suppressed: event.suppressed })),
  };
}

// ── /api/staff/reports/field-test ───────────────────────────────────────────

export type FieldTestReportInput = {
  periodDays: number;
  periodStart: number;
  nowMs: number;
  eventCounts: Array<{ eventType: string; count: number; participants: number }>;
  eventTimes: Array<{ eventType: string; createdAt: number }>;
};

type DailySeries = "guidedStart" | "guidedCompletion" | "guidedDropoff";
const SERIES: Record<DailySeries, string> = { guidedStart: "guided_start", guidedCompletion: "guided_completion", guidedDropoff: "guided_dropoff" };

export function buildFieldTestReport(input: FieldTestReportInput, min = MIN_CELL_SIZE) {
  const dates: string[] = [];
  const cursor = new Date(input.periodStart);
  cursor.setUTCHours(0, 0, 0, 0);
  const end = new Date(input.nowMs);
  end.setUTCHours(0, 0, 0, 0);
  while (cursor <= end) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  const raw: Record<DailySeries, Record<string, number>> = { guidedStart: {}, guidedCompletion: {}, guidedDropoff: {} };
  for (const series of Object.keys(SERIES) as DailySeries[]) for (const date of dates) raw[series][date] = 0;
  for (const row of input.eventTimes) {
    const date = new Date(Number(row.createdAt)).toISOString().slice(0, 10);
    for (const series of Object.keys(SERIES) as DailySeries[]) {
      if (row.eventType === SERIES[series] && date in raw[series]) raw[series][date] += 1;
    }
  }
  // The 30-day total of each series is shown in `events`, so each daily series gets
  // complementary suppression against it.
  const daily = {
    guidedStart: suppressCells(raw.guidedStart, { min }),
    guidedCompletion: suppressCells(raw.guidedCompletion, { min }),
    guidedDropoff: suppressCells(raw.guidedDropoff, { min }),
  };
  const history = dates.map((date) => {
    const start = daily.guidedStart.cells[date];
    const completion = daily.guidedCompletion.cells[date];
    const dropoff = daily.guidedDropoff.cells[date];
    const rate = (part: SuppressedCount, partRaw: number) => (start.suppressed || part.suppressed ? null : suppressRate(partRaw, raw.guidedStart[date], min));
    return {
      date,
      guidedStart: value(start),
      guidedCompletion: value(completion),
      guidedDropoff: value(dropoff),
      completionRate: rate(completion, raw.guidedCompletion[date]),
      dropoffRate: rate(dropoff, raw.guidedDropoff[date]),
    };
  });
  const events = input.eventCounts.map((row) => {
    const count = suppressCount(Number(row.count || 0), min);
    const participants = suppressCount(Number(row.participants || 0), min);
    return { eventType: row.eventType, count: value(count), participants: value(participants), suppressed: count.suppressed || participants.suppressed };
  });
  const totalOf = (eventType: string) => Number(input.eventCounts.find((row) => row.eventType === eventType)?.count || 0);
  const starts = suppressCount(totalOf("guided_start"), min);
  const completions = suppressCount(totalOf("guided_completion"), min);
  const dropoffs = suppressCount(totalOf("guided_dropoff"), min);
  return {
    periodDays: input.periodDays,
    minimumCellSize: min,
    privacy: `Counts only; no IP address, account ID, or free-text identity is stored. Counts from 1 to ${min - 1} are suppressed.`,
    events,
    rates: {
      completion: starts.suppressed || completions.suppressed ? null : suppressRate(totalOf("guided_completion"), totalOf("guided_start"), min),
      dropoff: starts.suppressed || dropoffs.suppressed ? null : suppressRate(totalOf("guided_dropoff"), totalOf("guided_start"), min),
    },
    history,
  };
}

// ── /api/staff/reports/zip-demand ───────────────────────────────────────────

export function buildZipDemandReport(rows: Array<{ zipCode: string; count: number }>, min = MIN_CELL_SIZE) {
  const counts: Record<string, number> = {};
  for (const row of rows) counts[String(row.zipCode)] = (counts[String(row.zipCode)] || 0) + Number(row.count || 0);
  // The report shows no total, so a hidden ZIP cannot be recovered by subtraction and no
  // complementary cell is needed. If a total is ever added, drop `totalShown: false`.
  const cells = suppressCells(counts, { min, totalShown: false });
  return {
    minimumCohort: min,
    minimumCellSize: min,
    demand: Object.entries(cells.cells)
      .map(([zipCode, cell]) => ({ zipCode, searchCount: value(cell), suppressed: cell.suppressed }))
      .sort((a, b) => (b.searchCount ?? -1) - (a.searchCount ?? -1) || a.zipCode.localeCompare(b.zipCode)),
  };
}
