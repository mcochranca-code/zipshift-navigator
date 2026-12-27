import path from "node:path";
import { englishCopy } from "./clientCopy";

/**
 * Plain-language check for client copy (brief (c)8; research target grade 5 to 8).
 * Flesch-Kincaid grade per string. Strings above the target are reported as
 * WARNINGS: this never fails the build or the tests.
 */
export const READING_GRADE_TARGET = 8;
/** Short labels ("Call 211") give noisy grades; only sentences of this many words or more are graded. */
const MIN_WORDS = 8;

export const CLIENT_COPY_FILES = [
  "client/src/pages/Home.tsx",
  "client/src/components/IntakeFormFlow.tsx",
  "client/src/components/ReferralStatusCheck.tsx",
  "client/src/components/StepTracker.tsx",
  "client/src/components/DvHotlineCard.tsx",
  "client/src/components/InstallPrompt.tsx",
  "client/src/components/OfflineBanner.tsx",
  "client/src/components/EmergencyResourceDirectory.tsx",
  "client/src/components/GuidedAccess.tsx",
  "client/src/components/ClientQuickGuideModal.tsx",
  "client/src/components/CoverageUpdates.tsx",
  "client/src/lib/stepTracker.ts",
  "client/src/lib/offline.ts",
  "shared/referralStatus.ts",
  "shared/sensitiveLocations.ts",
  "shared/recordProvenance.ts",
];

export function countSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!clean) return 0;
  if (clean.length <= 3) return 1;
  const trimmed = clean.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "");
  const groups = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

export function fleschKincaidGrade(text: string): number | null {
  const words = text.replace(/[\u2014\u2013/]/g, " ").split(/\s+/).map((word) => word.replace(/[^A-Za-z'-]/g, "")).filter((word) => /[A-Za-z]/.test(word));
  if (words.length < MIN_WORDS) return null;
  const sentences = Math.max(1, (text.match(/[.!?]+(\s|$)/g) || []).length);
  const syllables = words.reduce((total, word) => total + countSyllables(word), 0);
  return 0.39 * (words.length / sentences) + 11.8 * (syllables / words.length) - 15.59;
}

export type ReadabilityWarning = { file: string; line: number; grade: number; text: string };

export function readabilityWarnings(root = process.cwd(), files = CLIENT_COPY_FILES, target = READING_GRADE_TARGET): ReadabilityWarning[] {
  const warnings: ReadabilityWarning[] = [];
  for (const file of files) {
    for (const hit of englishCopy(path.join(root, file))) {
      const grade = fleschKincaidGrade(hit.text);
      if (grade !== null && grade > target) warnings.push({ file, line: hit.line, grade: Math.round(grade * 10) / 10, text: hit.text });
    }
  }
  return warnings.sort((a, b) => b.grade - a.grade);
}

// `pnpm check:readability`
if (process.argv[1] && /readability\.ts$/.test(process.argv[1])) {
  const warnings = readabilityWarnings();
  for (const warning of warnings) console.warn(`warning: grade ${warning.grade.toFixed(1)} > ${READING_GRADE_TARGET}  ${warning.file}:${warning.line}  ${warning.text.slice(0, 120)}`);
  console.log(`Readability: ${warnings.length} client string(s) above grade ${READING_GRADE_TARGET} (warnings only).`);
}
