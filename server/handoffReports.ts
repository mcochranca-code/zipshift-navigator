import { MIN_CELL_SIZE, displayCount, suppressCells, type SuppressedCount } from "../shared/smallCells";
import {
  CA_510,
  CE_CLOSURE_LABELS,
  HANDOFF_CODE_RELIABILITY,
  HANDOFF_RESEARCH_CODES,
  HHAP_PROXY_CONTEXT,
  HUD_REFERRAL_RESULTS,
  PROVISIONAL_CODE_LABEL,
  RELIABILITY_GATE,
  isHandoffState,
  mapStoredHandoff,
  type HandoffResearchCode,
  type HandoffState,
} from "../shared/handoffs";

/**
 * CE/HMIS closure-code aggregate for a Stanislaus CSA (CA-510) data-sharing
 * comparison (addendum M-2). Aggregate counts only, every cell through the
 * shared small-cell helper, with complementary suppression inside each set of
 * cells and consistency across sets that share a value. There is no row-level
 * output, so no second approver is needed; the CSV download is audited.
 *
 * The handoff outcome coding is provisional until the reliability gate is met,
 * and the HHAP proxy is attached as labelled context, never as a rate.
 */

export type HandoffReportRow = {
  state: HandoffState;
  closedFrom: HandoffState | null;
  withdrawnBy: string | null;
  researchCode: HandoffResearchCode;
  serviceCategory: string | null;
  sentAt: number | null;
  acceptedAt: number | null;
  serviceStartedAt: number | null;
};

export const OUTCOME_CELLS = ["service_begun", "declined_by_provider", "declined_by_client", "not_completed", "withdrawn_by_sender", "lost_contact", "still_open"] as const;
export type OutcomeCell = (typeof OUTCOME_CELLS)[number];

export type HandoffClosureReport = {
  cocCode: string;
  cocName: string;
  period: { from: string; to: string };
  minimumCellSize: number;
  reliabilityStatus: typeof HANDOFF_CODE_RELIABILITY;
  reliabilityGate: typeof RELIABILITY_GATE;
  provisionalNote: string;
  funnel: { referralSent: SuppressedCount; referralAccepted: SuppressedCount; serviceBegun: SuppressedCount };
  /** Descriptive local proportions. Hidden when any count they use is hidden. Not an access-improvement claim. */
  proportions: { acceptedOfSentPct: number | null; serviceBegunOfSentPct: number | null };
  outcomes: Record<OutcomeCell, SuppressedCount>;
  hudReferralResult: Record<keyof typeof HUD_REFERRAL_RESULTS, SuppressedCount>;
  researchCodes: Record<HandoffResearchCode, SuppressedCount>;
  byServiceCategory: Array<{ serviceCategory: string; referralSent: SuppressedCount }>;
  context: typeof HHAP_PROXY_CONTEXT;
};

const hide = (cell: SuppressedCount) => { cell.value = null; cell.suppressed = true; };
const copy = (cell: SuppressedCount): SuppressedCount => ({ ...cell });

function finalCell(row: HandoffReportRow): OutcomeCell {
  if (row.state !== "closed" && !["declined", "service_started", "dead_end", "withdrawn", "lost_contact"].includes(row.state)) return "still_open";
  const ce = mapStoredHandoff({ state: row.state, closedFrom: row.closedFrom, withdrawnBy: row.withdrawnBy }).ce;
  switch (ce) {
    case "service_begun":
    case "declined_by_provider":
    case "declined_by_client":
    case "not_completed":
    case "withdrawn_by_sender":
    case "lost_contact":
      return ce;
    default:
      return "still_open";
  }
}

/** Builds the suppressed CA-510-shaped report from handoffs sent in the period. */
export function buildHandoffClosureReport(rows: HandoffReportRow[], period: { from: string; to: string }, minimumCellSize = MIN_CELL_SIZE): HandoffClosureReport {
  const min = Math.max(1, Math.floor(minimumCellSize));
  const sent = rows.filter((row) => Boolean(row.sentAt) && isHandoffState(row.state));

  // Funnel: sent = accepted + not accepted; accepted = begun + accepted-not-begun.
  const accepted = sent.filter((row) => Boolean(row.acceptedAt));
  const begun = sent.filter((row) => Boolean(row.serviceStartedAt));
  const first = suppressCells({ accepted: accepted.length, notAccepted: sent.length - accepted.length }, { min });
  const second = suppressCells({ begun: begun.length, acceptedNotBegun: accepted.length - begun.length }, { min, totalShown: !first.cells.accepted.suppressed });
  const funnel = { referralSent: copy(first.total), referralAccepted: copy(first.cells.accepted), serviceBegun: copy(second.cells.begun) };

  // Final CE closure stage for each sent handoff: a partition of the sent total.
  const outcomeCounts = Object.fromEntries(OUTCOME_CELLS.map((cell) => [cell, 0])) as Record<OutcomeCell, number>;
  for (const row of sent) outcomeCounts[finalCell(row)] += 1;
  const outcomeSet = suppressCells(outcomeCounts, { min });
  const outcomes = Object.fromEntries(OUTCOME_CELLS.map((cell) => [cell, copy(outcomeSet.cells[cell])])) as Record<OutcomeCell, SuppressedCount>;

  // "Service begun" is the same number in both sets: hidden in one means hidden in both.
  if (funnel.serviceBegun.suppressed || outcomes.service_begun.suppressed) { hide(funnel.serviceBegun); hide(outcomes.service_begun); }

  // HUD 4.20 referral result reuses the outcome cells, so the two can never disagree.
  const hudReferralResult = {
    client_accepted: copy(outcomes.service_begun),
    client_rejected: copy(outcomes.declined_by_client),
    provider_rejected: copy(outcomes.declined_by_provider),
    no_result: copy(outcomes.lost_contact),
  };

  const codeCounts = Object.fromEntries(HANDOFF_RESEARCH_CODES.map((code) => [code, 0])) as Record<HandoffResearchCode, number>;
  for (const row of sent) codeCounts[row.researchCode] = (codeCounts[row.researchCode] ?? 0) + 1;
  const researchCodes = suppressCells(codeCounts, { min }).cells;

  const categories = new Map<string, number>();
  for (const row of sent) categories.set(row.serviceCategory || "Not recorded", (categories.get(row.serviceCategory || "Not recorded") ?? 0) + 1);
  const categoryKeys = Array.from(categories.keys()).sort((a, b) => a.localeCompare(b));
  const categorySet = suppressCells(Object.fromEntries(categoryKeys.map((key) => [key, categories.get(key) ?? 0])), { min });
  const byServiceCategory = categoryKeys.map((key) => ({ serviceCategory: key, referralSent: copy(categorySet.cells[key]) }));

  const proportion = (numerator: SuppressedCount, denominator: SuppressedCount) => {
    if (numerator.suppressed || denominator.suppressed || !denominator.value) return null;
    const value = numerator.value ?? 0;
    const remainder = (denominator.value ?? 0) - value;
    if (remainder > 0 && remainder < min) return null;
    return Math.round((value / (denominator.value as number)) * 1000) / 10;
  };

  return {
    cocCode: CA_510.cocCode,
    cocName: CA_510.name,
    period,
    minimumCellSize: min,
    reliabilityStatus: HANDOFF_CODE_RELIABILITY,
    reliabilityGate: RELIABILITY_GATE,
    provisionalNote: PROVISIONAL_CODE_LABEL,
    funnel,
    proportions: { acceptedOfSentPct: proportion(funnel.referralAccepted, funnel.referralSent), serviceBegunOfSentPct: proportion(funnel.serviceBegun, funnel.referralSent) },
    outcomes,
    hudReferralResult,
    researchCodes,
    byServiceCategory,
    context: HHAP_PROXY_CONTEXT,
  };
}

/**
 * CSV for the CA-510 comparison. Every row carries `reliability_status`, the
 * header notes say the coding is provisional, and the HHAP proxy sits in its own
 * `context` row with an empty value column, so it can never be read as a rate.
 */
export function handoffClosureReportToCsv(report: HandoffClosureReport) {
  const escape = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const show = (cell: SuppressedCount) => displayCount(cell, report.minimumCellSize);
  const base = [report.cocCode, report.period.from, report.period.to];
  const lines: unknown[][] = [["coc_code", "period_start", "period_end", "section", "measure", "value", "reliability_status", "note"]];
  const row = (section: string, measure: string, value: unknown, note = "") => lines.push([...base, section, measure, value, report.reliabilityStatus, note]);
  row("notes", "provisional_coding", "", report.provisionalNote);
  row("notes", "suppression", "", `Counts from 1 to ${report.minimumCellSize - 1} are shown as <${report.minimumCellSize}, with complementary suppression; proportions are blank when any count they use is suppressed.`);
  row("notes", "framing", "", "Descriptive counts from an informatics-based intervention strategy that supports navigators. Not an access-improvement claim.");
  row("funnel", "referral_sent", show(report.funnel.referralSent), CE_CLOSURE_LABELS.referral_sent);
  row("funnel", "referral_accepted", show(report.funnel.referralAccepted), CE_CLOSURE_LABELS.referral_accepted);
  row("funnel", "service_begun", show(report.funnel.serviceBegun), CE_CLOSURE_LABELS.service_begun);
  row("proportions", "accepted_of_sent_pct", report.proportions.acceptedOfSentPct ?? "suppressed", "Local, descriptive");
  row("proportions", "service_begun_of_sent_pct", report.proportions.serviceBegunOfSentPct ?? "suppressed", "Local, descriptive");
  for (const cell of OUTCOME_CELLS) row("closure", cell, show(report.outcomes[cell]), cell === "still_open" ? "Not closed yet" : CE_CLOSURE_LABELS[cell]);
  for (const [key, label] of Object.entries(HUD_REFERRAL_RESULTS)) row("hud_4_20_referral_result", key, show(report.hudReferralResult[key as keyof typeof HUD_REFERRAL_RESULTS]), label);
  for (const code of HANDOFF_RESEARCH_CODES) row("handoff_research_code", code, show(report.researchCodes[code]), "Derived research code");
  for (const item of report.byServiceCategory) row("service_category", item.serviceCategory, show(item.referralSent), "Referrals sent");
  row("context", "hhap_proxy_context", "", `${report.context.label}: ${report.context.text} Source: ${report.context.source}.`);
  return lines.map((line) => line.map(escape).join(",")).join("\n");
}

/** Month bounds (UTC) for a YYYY-MM period; defaults to the 12 months ending this month. */
export function parseReportPeriod(query: { from?: unknown; to?: unknown }, nowMs: number): { ok: true; from: string; to: string; startMs: number; endMs: number } | { ok: false; error: string } {
  const month = /^(\d{4})-(0[1-9]|1[0-2])$/;
  const current = new Date(nowMs);
  const defaultTo = `${current.getUTCFullYear()}-${String(current.getUTCMonth() + 1).padStart(2, "0")}`;
  const back = new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() - 11, 1));
  const defaultFrom = `${back.getUTCFullYear()}-${String(back.getUTCMonth() + 1).padStart(2, "0")}`;
  const from = typeof query.from === "string" && query.from ? query.from : defaultFrom;
  const to = typeof query.to === "string" && query.to ? query.to : defaultTo;
  const a = month.exec(from);
  const b = month.exec(to);
  if (!a || !b) return { ok: false, error: "Use YYYY-MM for the period." };
  const startMs = Date.UTC(Number(a[1]), Number(a[2]) - 1, 1);
  const endMs = Date.UTC(Number(b[1]), Number(b[2]), 1);
  if (endMs <= startMs) return { ok: false, error: "The period must end after it starts." };
  const months = (Number(b[1]) - Number(a[1])) * 12 + (Number(b[2]) - Number(a[2])) + 1;
  if (months > 36) return { ok: false, error: "Choose a period of 36 months or less." };
  return { ok: true, from, to, startMs, endMs };
}

