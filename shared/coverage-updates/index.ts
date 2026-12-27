import type { CoverageEdition } from "../coverageUpdates";
import edition202701 from "./2027-01.json";

/**
 * Every published Coverage updates edition. Add the new month's file here (one import, one entry)
 * when following docs/coverage-updates-runbook.md. Never delete a past edition; it stays in the archive.
 */
export const COVERAGE_EDITIONS: CoverageEdition[] = [
  edition202701 as CoverageEdition,
];
