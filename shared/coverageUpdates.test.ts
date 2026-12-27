import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { COVERAGE_EDITIONS } from "./coverage-updates";
import {
  currentEdition,
  earliestCheckDate,
  filterCoverageItems,
  isCalendarable,
  isOfficialSourceUrl,
  orderCoverageItems,
  validateCoverageEdition,
  validateCoverageItem,
  type CoverageEdition,
  type CoverageItem,
} from "./coverageUpdates";
import { fleschKincaidGrade } from "../scripts/readability";

const DIR = path.resolve(__dirname, "coverage-updates");

const ITEM: CoverageItem = {
  id: "2027-01-test-item",
  plan: "HPSJ",
  category: "renewal reminder",
  title: { en: "Renew on time", es: "Renueve a tiempo" },
  summary: { en: "Send back your renewal form by the due date.", es: "Devuelva su formulario de renovación antes de la fecha límite." },
  action: { en: "Look for a yellow envelope.", es: "Busque un sobre amarillo." },
  effective_date: "2027-03-01",
  counties: ["Stanislaus"],
  source_url: "https://www.hpsj.com/keep/",
  source_name: "HPSJ: Keep your Medi-Cal",
  checked_at: "2026-12-26",
};
const EDITION = { edition: "2027-01", published_at: "2026-12-26" };

describe("coverage update schema", () => {
  it("accepts a well-formed item", () => {
    expect(validateCoverageItem(ITEM, EDITION)).toEqual([]);
  });

  it("rejects an item without an official source URL", () => {
    for (const url of ["", "http://www.dhcs.ca.gov/x", "https://example.com/medi-cal", "https://dhcs.ca.gov.evil.com/", "https://medi-cal-news.com/", "not a url"]) {
      const errors = validateCoverageItem({ ...ITEM, source_url: url }, EDITION);
      expect(errors.join("\n"), url).toMatch(/official source/);
    }
    const missing = { ...ITEM } as Partial<CoverageItem>;
    delete missing.source_url;
    expect(validateCoverageItem(missing, EDITION).join("\n")).toMatch(/official source/);
  });

  it("rejects an item whose check is older than the edition allows", () => {
    expect(earliestCheckDate("2027-01")).toBe("2026-11-17");
    expect(validateCoverageItem({ ...ITEM, checked_at: "2026-11-16" }, EDITION).join("\n")).toMatch(/older than this edition allows/);
    // A carried-forward item keeps last month's check date and fails until it is checked again.
    expect(validateCoverageItem({ ...ITEM, checked_at: "2026-12-26" }, { edition: "2027-03", published_at: "2027-02-27" }).join("\n")).toMatch(/older than this edition allows/);
    expect(validateCoverageItem({ ...ITEM, checked_at: "2026-12-27" }, EDITION).join("\n")).toMatch(/after the edition's published_at/);
    expect(validateCoverageItem({ ...ITEM, checked_at: "12/26/2026" }, EDITION).join("\n")).toMatch(/checked_at must be YYYY-MM-DD/);
  });

  it("rejects missing Spanish, untranslated Spanish, bad enums and bad dates", () => {
    expect(validateCoverageItem({ ...ITEM, summary: { en: ITEM.summary.en, es: "" } }, EDITION).join("\n")).toMatch(/summary.es is missing/);
    expect(validateCoverageItem({ ...ITEM, title: { en: "Same", es: "Same" } }, EDITION).join("\n")).toMatch(/not translated/);
    expect(validateCoverageItem({ ...ITEM, plan: "Anthem" }, EDITION).join("\n")).toMatch(/plan must be/);
    expect(validateCoverageItem({ ...ITEM, category: "news" }, EDITION).join("\n")).toMatch(/category must be/);
    expect(validateCoverageItem({ ...ITEM, counties: ["Fresno"] }, EDITION).join("\n")).toMatch(/counties/);
    expect(validateCoverageItem({ ...ITEM, effective_date: "2027-02-30" }, EDITION).join("\n")).toMatch(/effective_date/);
    expect(validateCoverageItem({ ...ITEM, category: "deadline", effective_date: null }, EDITION).join("\n")).toMatch(/deadline needs/);
    expect(validateCoverageItem({ ...ITEM, more_sources: [{ name: "Blog", url: "https://example.com" }] }, EDITION).join("\n")).toMatch(/more_sources/);
  });

  it("recognises official hosts and their subdomains only", () => {
    expect(isOfficialSourceUrl("https://www.dhcs.ca.gov/medi-cal/updates/medi-cal-changes")).toBe(true);
    expect(isOfficialSourceUrl("https://mcweb.apps.prd.cammis.medi-cal.ca.gov/news/34207")).toBe(true);
    expect(isOfficialSourceUrl("https://www.healthnet.com/content/healthnet/en_us/members/medi-cal.html")).toBe(true);
    expect(isOfficialSourceUrl("https://stanworks.com/medi-cal/index.html")).toBe(true);
    expect(isOfficialSourceUrl("https://www.medicaid.gov/federal-policy-guidance/downloads/smd26006.pdf")).toBe(true);
    expect(isOfficialSourceUrl("https://incredable.com/medi-cal-managed-care-plans-by-county")).toBe(false);
    expect(isOfficialSourceUrl("https://notca.gov/")).toBe(false);
  });

  it("rejects duplicate ids inside an edition", () => {
    const edition = { ...COVERAGE_EDITIONS[0], items: [ITEM, ITEM] };
    expect(validateCoverageEdition({ ...edition, published_at: "2026-12-26" }).join("\n")).toMatch(/duplicate id/);
  });
});

describe("published editions", () => {
  const files = readdirSync(DIR).filter((name) => /^\d{4}-\d{2}\.json$/.test(name)).sort();

  it("registers every edition file in shared/coverage-updates/index.ts", () => {
    expect(files.length).toBeGreaterThan(0);
    expect(COVERAGE_EDITIONS.map((edition) => `${edition.edition}.json`).sort()).toEqual(files);
  });

  it.each(files)("%s passes validation and matches its file name", (file) => {
    const edition = JSON.parse(readFileSync(path.join(DIR, file), "utf8")) as CoverageEdition;
    expect(edition.edition).toBe(file.replace(".json", ""));
    expect(validateCoverageEdition(edition)).toEqual([]);
    for (const item of edition.items) expect(item.id.startsWith(`${edition.edition}-`), item.id).toBe(true);
  });

  it("keeps the English near a 5th-8th grade reading level (no summary above grade 10)", () => {
    for (const edition of COVERAGE_EDITIONS) {
      for (const item of edition.items) {
        for (const text of [item.summary.en, item.action.en]) {
          const grade = fleschKincaidGrade(text);
          if (grade !== null) expect(grade, `${item.id}: ${text}`).toBeLessThanOrEqual(10);
        }
      }
    }
  });

  it("says plainly whether Health Net serves each county (Health Net items stay in counties it serves)", () => {
    const january = COVERAGE_EDITIONS.find((edition) => edition.edition === "2027-01")!;
    for (const item of january.items.filter((entry) => entry.plan === "Health Net")) expect(item.counties).not.toContain("Merced");
    expect(january.items.some((item) => item.counties.includes("Merced") && /Health Net/.test(item.summary.en) && /not/.test(item.summary.en))).toBe(true);
  });
});

describe("helpers", () => {
  const older = { ...COVERAGE_EDITIONS[0], edition: "2026-12", published_at: "2026-11-28" } as CoverageEdition;
  const future = { ...COVERAGE_EDITIONS[0], edition: "2027-02", published_at: "2027-01-28" } as CoverageEdition;

  it("shows the newest published edition first", () => {
    expect(currentEdition([older, COVERAGE_EDITIONS[0], future], "2027-01-10")?.edition).toBe("2027-01");
    expect(currentEdition([older, COVERAGE_EDITIONS[0], future], "2027-01-28")?.edition).toBe("2027-02");
    expect(currentEdition([future], "2026-12-01")?.edition).toBe("2027-02");
    expect(currentEdition([], "2027-01-01")).toBeNull();
  });

  it("filters by plan, orders dated items soonest first, and offers calendars only for upcoming dates", () => {
    const items = COVERAGE_EDITIONS[0].items;
    expect(filterCoverageItems(items, "all")).toHaveLength(items.length);
    expect(filterCoverageItems(items, "HPSJ").every((item) => item.plan === "HPSJ")).toBe(true);
    const ordered = orderCoverageItems(items);
    const dated = ordered.filter((item) => item.effective_date).map((item) => item.effective_date!);
    expect(dated).toEqual([...dated].sort());
    expect(ordered.slice(dated.length).every((item) => item.effective_date === null)).toBe(true);
    expect(isCalendarable({ ...ITEM, effective_date: "2027-01-01" }, "2026-12-26")).toBe(true);
    expect(isCalendarable({ ...ITEM, effective_date: "2026-09-01" }, "2026-12-26")).toBe(false);
    expect(isCalendarable({ ...ITEM, effective_date: null }, "2026-12-26")).toBe(false);
  });
});
