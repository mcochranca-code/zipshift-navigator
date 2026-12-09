/**
 * Small-cell suppression: the one helper every report and export uses
 * (staff workflow spec §6, PR 1; HHS/CMS cell suppression policy).
 *
 * A count of 1–10 is never shown. Zero is shown (it discloses no one).
 * When a set of cells sums to a total that stays visible and exactly one cell
 * is hidden, the next-smallest visible non-zero cell is hidden too, so the
 * hidden value cannot be recovered by subtraction (complementary suppression).
 * Rates and medians are hidden whenever any count they are built from is hidden.
 */

/** Cells with fewer than this many people or events are suppressed. */
export const MIN_CELL_SIZE = 11;

export type SuppressedCount = { value: number | null; suppressed: boolean };

/** One count, suppressed when it is 1 to (min − 1). */
export function suppressCount(value: number, min = MIN_CELL_SIZE): SuppressedCount {
  const safe = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  return safe > 0 && safe < min ? { value: null, suppressed: true } : { value: safe, suppressed: false };
}

/**
 * Complementary suppression in place: when the total is visible and exactly one
 * cell is hidden, also hide the next-smallest visible non-zero cell.
 */
export function complementarySuppress(cells: SuppressedCount[], totalVisible: boolean) {
  if (!totalVisible) return;
  if (cells.filter((item) => item.suppressed).length !== 1) return;
  const candidate = cells
    .filter((item) => !item.suppressed && (item.value ?? 0) > 0)
    .sort((a, b) => (a.value ?? 0) - (b.value ?? 0))[0];
  if (candidate) {
    candidate.value = null;
    candidate.suppressed = true;
  }
}

export type SuppressedCells<K extends string> = {
  cells: Record<K, SuppressedCount>;
  total: SuppressedCount;
  minimumCellSize: number;
};

/**
 * Suppresses a set of cells that add up to a total. The total is suppressed by
 * the same rule, and complementary suppression protects any hidden cell.
 * Pass `totalShown: false` when the report never shows (or lets anyone derive)
 * the total; complementary suppression is then unnecessary.
 */
export function suppressCells<K extends string>(counts: Record<K, number>, options: { min?: number; totalShown?: boolean } = {}): SuppressedCells<K> {
  const min = Math.max(1, Math.floor(options.min ?? MIN_CELL_SIZE));
  const keys = Object.keys(counts) as K[];
  const cells = Object.fromEntries(keys.map((key) => [key, suppressCount(counts[key], min)])) as Record<K, SuppressedCount>;
  const rawTotal = keys.reduce((sum, key) => sum + (Number.isFinite(counts[key]) ? Math.max(0, counts[key]) : 0), 0);
  const total = suppressCount(rawTotal, min);
  complementarySuppress(Object.values(cells) as SuppressedCount[], options.totalShown !== false && !total.suppressed);
  return { cells, total, minimumCellSize: min };
}

/** A percentage, shown only when its numerator, denominator and remainder are all reportable. */
export function suppressRate(numerator: number, denominator: number, min = MIN_CELL_SIZE): number | null {
  if (!denominator || denominator < min) return null;
  const remainder = denominator - numerator;
  if (numerator > 0 && numerator < min) return null;
  if (remainder > 0 && remainder < min) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

/** Plain value for a CSV or PDF cell: the count, or "<11" when suppressed. */
export function displayCount(cell: SuppressedCount, min = MIN_CELL_SIZE) {
  return cell.suppressed ? `<${min}` : String(cell.value ?? 0);
}
