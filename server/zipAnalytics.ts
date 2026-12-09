import { MIN_CELL_SIZE, suppressCount } from "../shared/smallCells";

export const COVERED_ZIPS = ["95307", "95350", "95351", "95354", "95355", "95356", "95357", "95358", "95380", "95381", "95382"] as const;

/** Checks whether a ZIP code is in the supported service area. */
export function isCoveredZip(zipCode: string) {
  return (COVERED_ZIPS as readonly string[]).includes(zipCode);
}

/** Suppresses low-volume ZIP counts with the shared small-cell rule (1–10 hidden). */
export function presentAggregateDemand(zipCode: string, count: number, minimumCohort = MIN_CELL_SIZE) {
  const cell = suppressCount(count, minimumCohort);
  return { zipCode, searchCount: cell.value, suppressed: cell.suppressed };
}
