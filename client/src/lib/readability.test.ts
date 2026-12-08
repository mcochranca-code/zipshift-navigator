import path from "node:path";
import { describe, expect, it } from "vitest";
import { READING_GRADE_TARGET, fleschKincaidGrade, readabilityWarnings } from "../../../scripts/readability";

// Brief (c)8: plain language near grade 5 to 8. Above-target copy is a WARNING, never a failure.
describe("readability check", () => {
  it("grades plain sentences low and dense ones high", () => {
    expect(fleschKincaidGrade("Call first to check they are open and can help you today.")!).toBeLessThan(READING_GRADE_TARGET);
    expect(fleschKincaidGrade("Comprehensive interdisciplinary coordination necessitates authorization documentation verification procedures.")!).toBeGreaterThan(12);
    expect(fleschKincaidGrade("Call 211")).toBeNull();
  });

  it("reports client copy above grade 8 as warnings only", () => {
    const warnings = readabilityWarnings(path.resolve(__dirname, "../../.."));
    for (const warning of warnings) console.warn(`[readability] grade ${warning.grade} ${warning.file}:${warning.line} ${warning.text.slice(0, 100)}`);
    expect(Array.isArray(warnings)).toBe(true);
  });
});
