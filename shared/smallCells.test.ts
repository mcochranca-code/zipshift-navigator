import { describe, expect, it } from "vitest";
import { MIN_CELL_SIZE, displayCount, suppressCells, suppressCount, suppressRate } from "./smallCells";

describe("shared small-cell suppression (spec §6, PR 1)", () => {
  it("uses a minimum cell size of 11", () => {
    expect(MIN_CELL_SIZE).toBe(11);
  });

  it("hides every count from 1 to 10 and shows 0 and 11+", () => {
    expect(suppressCount(0)).toEqual({ value: 0, suppressed: false });
    for (let n = 1; n <= 10; n += 1) expect(suppressCount(n)).toEqual({ value: null, suppressed: true });
    expect(suppressCount(11)).toEqual({ value: 11, suppressed: false });
    expect(displayCount(suppressCount(4))).toBe("<11");
  });

  it("hides a complementary cell so a hidden cell cannot be recovered from the total", () => {
    const result = suppressCells({ a: 3, b: 40, c: 25 });
    expect(result.total).toEqual({ value: 68, suppressed: false });
    expect(result.cells.a.suppressed).toBe(true);
    // The smallest other non-zero cell is hidden too: 68 − 40 no longer gives a + c individually.
    expect(result.cells.c.suppressed).toBe(true);
    expect(result.cells.b).toEqual({ value: 40, suppressed: false });
  });

  it("needs no complementary cell when the total is hidden or not shown", () => {
    expect(suppressCells({ a: 3, b: 4 }).total.suppressed).toBe(true);
    const notShown = suppressCells({ a: 3, b: 40 }, { totalShown: false });
    expect(notShown.cells.b.suppressed).toBe(false);
  });

  it("shows a rate only when its numerator, denominator and remainder are reportable", () => {
    expect(suppressRate(20, 40)).toBe(50);
    expect(suppressRate(5, 40)).toBeNull();
    expect(suppressRate(35, 40)).toBeNull();
    expect(suppressRate(0, 40)).toBe(0);
    expect(suppressRate(5, 8)).toBeNull();
  });
});
