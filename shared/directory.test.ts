import { describe, expect, it } from "vitest";
import {
  type DirectoryListing,
  NOT_STATED,
  PUBLIC_VERIFICATION_STATUS,
  WITHHELD_FOR_SAFETY,
  filterListings,
  isWithheldListing,
  matchesFilters,
  noIdNeeded,
  openState,
  parseFilterQuery,
  parseSchedule,
  publicListings,
} from "./directory";

function listing(overrides: Partial<DirectoryListing> = {}): DirectoryListing {
  return {
    id: "ZS-D-9999",
    name: "Test pantry",
    category: "food",
    extraCategories: [],
    subcategories: ["food pantry"],
    description: "",
    address: "1 Main St, Modesto, CA 95354",
    city: "Modesto",
    zip: "95354",
    phone: "(209) 555-0100",
    hours: "Mon-Fri 9:00 AM-5:00 PM",
    eligibility: NOT_STATED,
    documents: NOT_STATED,
    documentAlternatives: NOT_STATED,
    documentsDisclosedBeforeVisit: NOT_STATED,
    spanishIntake: NOT_STATED,
    interpreterOnRequest: NOT_STATED,
    walkIn: NOT_STATED,
    cost: NOT_STATED,
    transitRoute: NOT_STATED,
    website: null,
    sourceUrl: "https://example.org",
    accessDate: "2026-12-12",
    verificationStatus: PUBLIC_VERIFICATION_STATUS,
    sensitive: false,
    baselineListingId: null,
    origin: "research-2026-12-10",
    ...overrides,
  };
}

// 2026-12-14 is a Monday. Times are Pacific (UTC-8 in December).
const mondayAt = (hhmm: string) => new Date(`2026-12-14T${hhmm}:00-08:00`);
const wednesdayAt = (hhmm: string) => new Date(`2026-12-16T${hhmm}:00-08:00`);

describe("hours parser", () => {
  it("reads 24/7 and simple weekday ranges", () => {
    expect(parseSchedule("24/7")).toEqual({ always: true });
    const schedule = parseSchedule("Mon-Fri 8:00 AM-5:00 PM");
    expect(schedule && "days" in schedule && schedule.days[1]).toEqual([[480, 1020]]);
    expect(schedule && "days" in schedule && schedule.days[0]).toBeUndefined();
  });

  it("reads split days and split ranges", () => {
    const schedule = parseSchedule("Mon, Wed, Thu 8:00 AM-6:00 PM; Tue 8:00 AM-8:00 PM; Fri 8:00 AM-5:00 PM");
    expect(schedule && "days" in schedule && schedule.days[2]).toEqual([[480, 1200]]);
    const split = parseSchedule("Mon, Wed, Fri 10:30 AM-11:00 AM, 1:30 PM-2:00 PM");
    expect(split && "days" in split && split.days[3]).toEqual([[630, 660], [810, 840]]);
    expect(parseSchedule("Mon-Wed, Fri 8:30 AM-12:30 PM, 1:00 PM-4:30 PM")).not.toBeNull();
  });

  it("ignores supplemental segments such as on-call", () => {
    expect(parseSchedule("Mon-Fri 8:00 AM-5:00 PM; on-call 24/7")).not.toBeNull();
  });

  it("refuses to guess at monthly, appointment and unstated hours", () => {
    for (const hours of ["3rd Mon of the month 9:00 AM-10:30 AM", "By appointment only", NOT_STATED, "per public source: not stated", "Varies by branch", "Mon-Fri 8:30 AM-4:30 PM (closed 3rd Thu of each month)", ""]) {
      expect(parseSchedule(hours)).toBeNull();
    }
  });

  it("answers open, closed or hours not stated in county time", () => {
    expect(openState("Mon-Fri 9:00 AM-5:00 PM", mondayAt("10:00"))).toBe("open");
    expect(openState("Mon-Fri 9:00 AM-5:00 PM", mondayAt("17:30"))).toBe("closed");
    expect(openState("Wed 2:30 PM-4:30 PM", wednesdayAt("15:00"))).toBe("open");
    expect(openState("1st Wed of the month 8:00 AM-10:00 AM", wednesdayAt("09:00"))).toBe("hours not stated");
    expect(openState("24/7", mondayAt("03:00"))).toBe("open");
  });
});

describe("quick filters", () => {
  const now = mondayAt("10:00");

  it("open now only matches parseable hours that are open", () => {
    expect(matchesFilters(listing(), { openNow: true }, now)).toBe(true);
    expect(matchesFilters(listing({ hours: "Tue 9:00 AM-5:00 PM" }), { openNow: true }, now)).toBe(false);
    expect(matchesFilters(listing({ hours: NOT_STATED }), { openNow: true }, now)).toBe(false);
  });

  it("walk-in, Spanish, free and near-bus need a stated yes", () => {
    expect(matchesFilters(listing({ walkIn: "yes" }), { walkIn: true }, now)).toBe(true);
    expect(matchesFilters(listing({ walkIn: "walk-in or appointment" }), { walkIn: true }, now)).toBe(true);
    expect(matchesFilters(listing({ walkIn: "appointment" }), { walkIn: true }, now)).toBe(false);
    expect(matchesFilters(listing({ spanishIntake: "yes" }), { spanish: true }, now)).toBe(true);
    expect(matchesFilters(listing(), { spanish: true }, now)).toBe(false);
    expect(matchesFilters(listing({ cost: "free" }), { free: true }, now)).toBe(true);
    expect(matchesFilters(listing({ cost: "$34 per copy" }), { free: true }, now)).toBe(false);
    expect(matchesFilters(listing({ transitRoute: "Route 25" }), { nearBus: true }, now)).toBe(true);
    expect(matchesFilters(listing(), { nearBus: true }, now)).toBe(false);
  });

  it("no ID needed is claimed only from a listed inventory without a required photo ID", () => {
    expect(noIdNeeded(listing({ documents: NOT_STATED }))).toBe(false);
    expect(noIdNeeded(listing({ documents: [] }))).toBe(true);
    expect(noIdNeeded(listing({ documents: [{ type: "photo_id", label: "Photo ID", level: "required" }] }))).toBe(false);
    expect(noIdNeeded(listing({ documents: [{ type: "photo_id", label: "Photo ID", level: "encouraged" }] }))).toBe(true);
    expect(noIdNeeded(listing({ documents: NOT_STATED, documentAlternatives: "No ID required" }))).toBe(true);
  });

  it("city matches the city or countywide listings; category matches extra categories", () => {
    expect(matchesFilters(listing({ city: "Turlock" }), { city: "Modesto" }, now)).toBe(false);
    expect(matchesFilters(listing({ city: "Countywide" }), { city: "Modesto" }, now)).toBe(true);
    expect(matchesFilters(listing({ category: "shelter", extraCategories: ["food"] }), { category: "food" }, now)).toBe(true);
    expect(matchesFilters(listing({ category: "shelter" }), { category: "food" }, now)).toBe(false);
  });

  it("parses query strings and drops unknown cities and categories", () => {
    const filters = parseFilterQuery({ openNow: "1", noId: "true", city: "Atlantis", category: "dv-ish", q: "pantry" });
    expect(filters.openNow).toBe(true);
    expect(filters.noIdNeeded).toBe(true);
    expect(filters.city).toBe("");
    expect(filters.category).toBe("");
    expect(filters.query).toBe("pantry");
  });
});

describe("domestic-violence listings", () => {
  it("are withheld by flag or by category and never returned by public filtering", () => {
    const dv = listing({ id: "ZS-D-0001", name: "Safe house", category: "dv", sensitive: true, documents: WITHHELD_FOR_SAFETY });
    const flagged = listing({ id: "ZS-D-0002", name: "Advocacy", category: "legal", sensitive: true });
    const open = listing({ id: "ZS-D-0003" });
    expect(isWithheldListing(dv)).toBe(true);
    expect(isWithheldListing(flagged)).toBe(true);
    expect(publicListings([dv, flagged, open]).map((item) => item.id)).toEqual(["ZS-D-0003"]);
    expect(filterListings([dv, flagged, open], { category: "dv" })).toEqual([]);
  });
});
