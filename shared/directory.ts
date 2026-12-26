/**
 * ZipShift public resource directory: listing model, need-based quick filters,
 * search and provenance.
 *
 * Part of the informatics-based intervention strategy: the directory records
 * what public sources say about each route to help, and says so plainly. It
 * makes no claim that it improves access. Every field comes from a public
 * source; when the source is silent the value is "not stated", never a guess.
 *
 * Spec items: C-2 (document inventory), M-3 (language-access route), M-4
 * (2026-11-11 audit baseline is frozen and linked, never edited), Privacy 5
 * (domestic-violence listings are stored but never sent to the public).
 */
import { redactPersonalDetails } from "./redact";
import { isSensitiveLocation } from "./sensitiveLocations";

export const NOT_STATED = "not stated" as const;
export const WITHHELD_FOR_SAFETY = "withheld for safety" as const;
export const PUBLIC_VERIFICATION_STATUS = "public source, not staff-verified" as const;
export const DIRECTORY_TIME_ZONE = "America/Los_Angeles";

export const DIRECTORY_CATEGORIES = [
  "shelter",
  "coordinated_entry",
  "housing",
  "food",
  "health",
  "id_documents",
  "benefits",
  "employment",
  "legal",
  "reentry",
  "veterans",
  "youth",
  "seniors_disability",
  "transportation",
  "phones_internet",
  "hygiene",
  "storage_mail",
  "pets",
  "dv",
  "crisis",
  "recovery",
  "dental",
  "library",
  "lgbtq",
  "faith_based",
] as const;
export type DirectoryCategory = (typeof DIRECTORY_CATEGORIES)[number];

/**
 * The nine CoC CA-510 cities, the unincorporated Stanislaus County communities that have listings,
 * plus listings reached by phone or online across the county.
 */
export const DIRECTORY_CITIES = [
  "Modesto",
  "Ceres",
  "Turlock",
  "Riverbank",
  "Oakdale",
  "Patterson",
  "Newman",
  "Waterford",
  "Hughson",
  "Salida",
  "Denair",
  "Empire",
  "Keyes",
  "Grayson",
  "Hickman",
  "Westley",
  "Countywide",
] as const;

export type YesNoNotStated = "yes" | "no" | typeof NOT_STATED;
export type DocumentType = "photo_id" | "ssn_card" | "birth_cert" | "income_proof" | "address_proof" | "other";
export type DirectoryDocument = { type: DocumentType; label: string; level: "required" | "encouraged" };
export type DocumentInventory = DirectoryDocument[] | typeof NOT_STATED | typeof WITHHELD_FOR_SAFETY;

export type DirectoryListing = {
  /** Stable ID: ZS-D-#### for 2026-12-10 research rows, AUD-L## for audit-only rows. */
  id: string;
  name: string;
  category: DirectoryCategory;
  /** Further need categories this listing also serves (used by the category filter). */
  extraCategories: DirectoryCategory[];
  subcategories: string[];
  description: string;
  /** Street address, or "no fixed site". */
  address: string;
  city: string;
  zip: string | null;
  phone: string;
  /** As written by the public source, or "not stated". */
  hours: string;
  eligibility: string;
  /** C-2 document inventory. */
  documents: DocumentInventory;
  documentAlternatives: string;
  documentsDisclosedBeforeVisit: YesNoNotStated | typeof WITHHELD_FOR_SAFETY;
  /** M-3 language-access route. */
  spanishIntake: YesNoNotStated;
  interpreterOnRequest: YesNoNotStated;
  walkIn: "yes" | "appointment" | "walk-in or appointment" | typeof NOT_STATED;
  cost: string;
  /** Nearest StanRTA (or city) route when the source states it, else "not stated". */
  transitRoute: string;
  website: string | null;
  sourceUrl: string;
  accessDate: string;
  verificationStatus: typeof PUBLIC_VERIFICATION_STATUS;
  /** Domestic-violence and other safety programs: stored, never public. */
  sensitive: boolean;
  /** Link to the frozen 2026-11-11 Published-Route Audit row, when this listing covers it. */
  baselineListingId: string | null;
  origin: "research-2026-12-10" | "route-audit-2026-11-11";
  /** Map position geocoded from the street address (US Census geocoder); null when there is no fixed street address. Never set for safety listings. */
  lat?: number | null;
  lng?: number | null;
};

/** The frozen 2026-11-11 audit row as imported (scripts/import-route-audit.py). Never edited. */
export type RouteAuditBaselineRow = {
  listingId: string;
  domain: string;
  organization: string;
  service: string;
  accessDate: string;
  sourceUrl: string;
  sources: { "211": string | null; provider: string | null; other: string | null };
  languages: string | null;
  spanishIntake: YesNoNotStated;
  interpreterOnRequest: YesNoNotStated;
  intake: { walkIn: number | null; phone: number | null; online: number | null; mail: number | null; referralOnly: number | null; appointmentRequired: number | null };
  hoursStated: number | null;
  eligibilityStated: number | null;
  documents: DirectoryDocument[] | typeof WITHHELD_FOR_SAFETY;
  documentsDisclosure: string;
  alternativesStated: boolean | null;
  sensitive: boolean;
  verificationStatus: string;
};

/* ------------------------------------------------------------------ */
/* Privacy                                                             */
/* ------------------------------------------------------------------ */

/** True for DV and other safety listings, by flag, category, or the shared sensitive-location patterns. */
export function isWithheldListing(listing: Pick<DirectoryListing, "sensitive" | "category" | "name" | "subcategories" | "address">) {
  if (listing.sensitive || listing.category === "dv") return true;
  return isSensitiveLocation({ name: listing.name, category: listing.category, subcategory: listing.subcategories.join(" "), address: listing.address });
}

/** The public directory: every listing except those withheld for safety. */
export function publicListings<T extends DirectoryListing>(listings: readonly T[]): T[] {
  return listings.filter((listing) => !isWithheldListing(listing));
}

/* ------------------------------------------------------------------ */
/* Hours                                                               */
/* ------------------------------------------------------------------ */

const DAY_INDEX: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const DAY_TOKEN = "(sun|mon|tue|wed|thu|fri|sat)[a-z]*\\.?";

/** minutes-from-midnight ranges for each weekday (0 = Sunday). */
export type WeeklySchedule = { always: true } | { days: Record<number, Array<[number, number]>> };

function parseClock(text: string): number | null {
  const match = text.trim().toLowerCase().replace(/\./g, "").match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)$/);
  if (!match) {
    if (/^noon$/.test(text.trim().toLowerCase())) return 12 * 60;
    return null;
  }
  let hour = Number(match[1]) % 12;
  if (match[3].startsWith("p")) hour += 12;
  return hour * 60 + Number(match[2] || 0);
}

function expandDays(spec: string): number[] | null {
  const days = new Set<number>();
  const parts = spec.split(/\s*(?:,|&|\/|\band\b)\s*/).filter(Boolean);
  for (const part of parts) {
    const range = part.match(new RegExp(`^${DAY_TOKEN}\\s*(?:-|–|to|through)\\s*${DAY_TOKEN}$`));
    const single = part.match(new RegExp(`^${DAY_TOKEN}$`));
    if (range) {
      const start = DAY_INDEX[range[1]];
      const end = DAY_INDEX[range[2]];
      for (let day = start; ; day = (day + 1) % 7) { days.add(day); if (day === end) break; }
    } else if (single) {
      days.add(DAY_INDEX[single[1]]);
    } else {
      return null;
    }
  }
  return days.size ? Array.from(days) : null;
}

/** Segments that describe something other than when the doors are open. They are ignored, not guessed at. */
const SUPPLEMENTAL_SEGMENT = /on-?call|as needed|evening groups?|treatment 24\/7|no dosing|appointments? (?:are )?(?:available|first)|by appointment/;

/**
 * Parses the schedule forms public sources use ("24/7", "Mon-Fri 8:00 AM-5:00 PM",
 * "Mon, Wed, Thu 8:00 AM-6:00 PM; Tue 8:00 AM-8:00 PM"). Returns null when any part
 * of the text cannot be read, so "open now" is only ever claimed from parseable hours.
 */
export function parseSchedule(hours: string | null | undefined): WeeklySchedule | null {
  const raw = (hours || "").trim();
  if (!raw || /^not stated$/i.test(raw) || /per public source:\s*not stated/i.test(raw)) return null;
  const text = raw.toLowerCase().replace(/\bnoon\b/g, "12:00 pm").replace(/[–—]/g, "-").replace(/^lobby\s+/, "");
  if (/\b(var(y|ies)|verify|call (?:for|ahead)|confirm|seasonal|holiday|weeks? of the month|1st|2nd|3rd|4th|first|second|third|fourth|last|monthly|every other)\b/.test(text)) {
    return /^\s*(24\/7|24 hours(?:, 7 days)?|open 24 hours)\s*$/.test(text) ? { always: true } : null;
  }
  if (/^\s*(24\/7|24 hours(?:,? 7 days(?: a week)?)?|open 24 hours)\s*$/.test(text)) return { always: true };
  const days: Record<number, Array<[number, number]>> = {};
  let any = false;
  for (const segmentRaw of text.split(/;|\n/)) {
    const segment = segmentRaw.trim().replace(/^lobby\s+/, "");
    if (!segment) continue;
    if (SUPPLEMENTAL_SEGMENT.test(segment)) continue;
    const match = segment.match(new RegExp(`^((?:${DAY_TOKEN}\\s*(?:(?:-|–|to|through|,|&|/|and)\\s*)?)+)\\s*:?\\s*(.+)$`));
    if (!match) return null;
    const dayList = expandDays(match[1].trim().replace(/[,\s]+$/, ""));
    if (!dayList) return null;
    const rest = match[match.length - 1];
    if (/^(24 hours|24\/7|open 24 hours)$/.test(rest.trim())) {
      for (const day of dayList) days[day] = [...(days[day] || []), [0, 24 * 60]];
      any = true;
      continue;
    }
    if (/^closed$/.test(rest.trim())) continue;
    const ranges: Array<[number, number]> = [];
    for (const piece of rest.split(/\s*(?:,|\band\b|&)\s*/)) {
      const range = piece.match(/^(\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?|a|p))\s*(?:-|to)\s*(\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?|a|p))(?:\s*\(.*\))?$/);
      if (!range) return null;
      const open = parseClock(range[1]);
      const close = parseClock(range[2]);
      if (open === null || close === null || close <= open) return null;
      ranges.push([open, close]);
    }
    if (!ranges.length) return null;
    for (const day of dayList) days[day] = [...(days[day] || []), ...ranges];
    any = true;
  }
  return any ? { days } : null;
}

export type OpenState = "open" | "closed" | "hours not stated";

/** Weekday and minutes in Stanislaus County's own time zone, whatever the server or phone clock says. */
export function countyClock(now: Date): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: DIRECTORY_TIME_ZONE, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const weekday = (parts.find((part) => part.type === "weekday")?.value || "Sun").toLowerCase().slice(0, 3);
  const hour = Number(parts.find((part) => part.type === "hour")?.value || 0) % 24;
  const minute = Number(parts.find((part) => part.type === "minute")?.value || 0);
  return { day: DAY_INDEX[weekday] ?? 0, minutes: hour * 60 + minute };
}

/** "open" / "closed" only when the hours are parseable; otherwise "hours not stated". */
export function openState(hours: string | null | undefined, now: Date = new Date()): OpenState {
  const schedule = parseSchedule(hours);
  if (!schedule) return "hours not stated";
  if ("always" in schedule) return "open";
  const { day, minutes } = countyClock(now);
  return (schedule.days[day] || []).some(([open, close]) => minutes >= open && minutes < close) ? "open" : "closed";
}

/* ------------------------------------------------------------------ */
/* Need-based quick filters                                            */
/* ------------------------------------------------------------------ */

export type QuickFilters = {
  openNow?: boolean;
  walkIn?: boolean;
  noIdNeeded?: boolean;
  spanish?: boolean;
  free?: boolean;
  nearBus?: boolean;
  /** One of DIRECTORY_CITIES, or empty for all. Countywide (phone/online) listings match every city. */
  city?: string;
  category?: DirectoryCategory | "";
  query?: string;
};

export const QUICK_FILTER_KEYS = ["openNow", "walkIn", "noIdNeeded", "spanish", "free", "nearBus"] as const;
export type QuickFilterKey = (typeof QUICK_FILTER_KEYS)[number];

export function acceptsWalkIn(listing: Pick<DirectoryListing, "walkIn">) {
  return listing.walkIn === "yes" || listing.walkIn === "walk-in or appointment";
}

/**
 * "No ID needed" is claimed only when the source lists its documents and none is
 * a required identity document, or states that ID is not required.
 */
export function noIdNeeded(listing: Pick<DirectoryListing, "documents" | "documentAlternatives">) {
  if (/\b(no (?:photo )?id(?:entification)? (?:is )?(?:needed|required)|id not required|without (?:an )?id)\b/i.test(listing.documentAlternatives || "")) return true;
  if (!Array.isArray(listing.documents)) return false;
  return !listing.documents.some((doc) => doc.type === "photo_id" && doc.level === "required");
}

export function isFree(listing: Pick<DirectoryListing, "cost">) {
  return /^\s*(free|no cost|no-cost)\b/i.test(listing.cost || "");
}

export function nearBusRoute(listing: Pick<DirectoryListing, "transitRoute">) {
  const route = (listing.transitRoute || "").trim();
  return Boolean(route) && !/^not stated$/i.test(route);
}

export function servesCategory(listing: Pick<DirectoryListing, "category" | "extraCategories">, category: string) {
  return listing.category === category || listing.extraCategories.includes(category as DirectoryCategory);
}

function searchText(listing: DirectoryListing) {
  return [listing.name, listing.category.replace(/_/g, " "), ...listing.extraCategories.map((item) => item.replace(/_/g, " ")), ...listing.subcategories, listing.description, listing.address, listing.city, listing.zip || "", listing.phone, listing.eligibility]
    .join(" \u2022 ")
    .toLowerCase();
}

export function matchesQuery(listing: DirectoryListing, query: string) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const text = searchText(listing);
  return terms.every((term) => text.includes(term));
}

export function matchesFilters(listing: DirectoryListing, filters: QuickFilters, now: Date = new Date()) {
  if (filters.openNow && openState(listing.hours, now) !== "open") return false;
  if (filters.walkIn && !acceptsWalkIn(listing)) return false;
  if (filters.noIdNeeded && !noIdNeeded(listing)) return false;
  if (filters.spanish && listing.spanishIntake !== "yes") return false;
  if (filters.free && !isFree(listing)) return false;
  if (filters.nearBus && !nearBusRoute(listing)) return false;
  if (filters.city && filters.city !== "all" && listing.city !== filters.city && listing.city !== "Countywide") return false;
  if (filters.category && !servesCategory(listing, filters.category)) return false;
  if (filters.query && !matchesQuery(listing, filters.query)) return false;
  return true;
}

/** Public search: safety listings are always removed first, then the filters apply. Sorted by name, never ranked. */
export function filterListings(listings: readonly DirectoryListing[], filters: QuickFilters, now: Date = new Date()) {
  return publicListings(listings)
    .filter((listing) => matchesFilters(listing, filters, now))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Reads quick filters from a query string object (server) or URLSearchParams-like map. */
export function parseFilterQuery(query: Record<string, unknown>): QuickFilters {
  const on = (key: string) => ["1", "true", "yes", "on"].includes(String(query[key] ?? "").toLowerCase());
  const category = String(query.category || "");
  const city = String(query.city || "");
  return {
    openNow: on("openNow"),
    walkIn: on("walkIn"),
    noIdNeeded: on("noId") || on("noIdNeeded"),
    spanish: on("spanish"),
    free: on("free"),
    nearBus: on("nearBus"),
    city: (DIRECTORY_CITIES as readonly string[]).includes(city) ? city : "",
    category: (DIRECTORY_CATEGORIES as readonly string[]).includes(category) ? (category as DirectoryCategory) : "",
    query: String(query.q || query.search || "").slice(0, 120),
  };
}

export function countBy<T>(items: readonly T[], key: (item: T) => string | string[]) {
  const counts: Record<string, number> = {};
  for (const item of items) {
    const keys = key(item);
    for (const value of Array.isArray(keys) ? keys : [keys]) counts[value] = (counts[value] || 0) + 1;
  }
  return counts;
}

/* ------------------------------------------------------------------ */
/* What to bring (C-2) and provenance                                  */
/* ------------------------------------------------------------------ */

export type WhatToBring =
  | { state: "listed"; required: DirectoryDocument[]; encouraged: DirectoryDocument[]; alternatives: string | null; disclosedBeforeVisit: string }
  | { state: "none listed"; alternatives: string | null }
  | { state: typeof NOT_STATED }
  | { state: typeof WITHHELD_FOR_SAFETY };

export function whatToBring(listing: Pick<DirectoryListing, "documents" | "documentAlternatives" | "documentsDisclosedBeforeVisit">): WhatToBring {
  if (listing.documents === WITHHELD_FOR_SAFETY) return { state: WITHHELD_FOR_SAFETY };
  if (listing.documents === NOT_STATED) return { state: NOT_STATED };
  const alternatives = listing.documentAlternatives && listing.documentAlternatives !== NOT_STATED ? listing.documentAlternatives : null;
  if (!listing.documents.length) return { state: "none listed", alternatives };
  return {
    state: "listed",
    required: listing.documents.filter((doc) => doc.level === "required"),
    encouraged: listing.documents.filter((doc) => doc.level === "encouraged"),
    alternatives,
    disclosedBeforeVisit: listing.documentsDisclosedBeforeVisit,
  };
}

export type ListingProvenance = {
  verificationStatus: string;
  sourceUrl: string;
  accessDate: string;
  ageDays: number;
  /** Always true: nothing here was checked by staff, and public pages change. */
  mayBeOutOfDate: true;
  baselineListingId: string | null;
};

export function listingProvenance(listing: Pick<DirectoryListing, "verificationStatus" | "sourceUrl" | "accessDate" | "baselineListingId">, now: Date = new Date()): ListingProvenance {
  const accessed = new Date(`${listing.accessDate}T12:00:00Z`);
  const ageDays = Number.isNaN(accessed.getTime()) ? 0 : Math.max(0, Math.floor((now.getTime() - accessed.getTime()) / 86_400_000));
  return { verificationStatus: listing.verificationStatus, sourceUrl: listing.sourceUrl, accessDate: listing.accessDate, ageDays, mayBeOutOfDate: true, baselineListingId: listing.baselineListingId };
}

/* ------------------------------------------------------------------ */
/* Report a problem                                                    */
/* ------------------------------------------------------------------ */

export const LISTING_PROBLEM_REASONS = ["phone", "address", "hours", "eligibility", "documents", "closed", "language", "other"] as const;
export type ListingProblemReason = (typeof LISTING_PROBLEM_REASONS)[number];

export function isListingProblemReason(value: unknown): value is ListingProblemReason {
  return typeof value === "string" && (LISTING_PROBLEM_REASONS as readonly string[]).includes(value);
}

/** Optional note on a problem report: short, and stripped of personal details before it is stored. */
export const LISTING_REPORT_NOTE_MAX = 280;

/** A "wrong phone" note may carry the listing's correct number; every other note has phone numbers removed. */
export function sanitizeListingReportNote(raw: unknown, reason: ListingProblemReason): string {
  return redactPersonalDetails(raw, { maxLength: LISTING_REPORT_NOTE_MAX, keepPhoneNumbers: reason === "phone" });
}

/** Steward queue status: a report is open until a steward checks the listing and resolves it. */
export const LISTING_REPORT_STATUSES = ["open", "resolved"] as const;
export type ListingReportStatus = (typeof LISTING_REPORT_STATUSES)[number];

export function isListingReportStatus(value: unknown): value is ListingReportStatus {
  return typeof value === "string" && (LISTING_REPORT_STATUSES as readonly string[]).includes(value);
}

/** What the staff/admin workspace shows for one report (never a case id, never who reported it). */
export type ListingReport = {
  id: string;
  listingId: string | null;
  listingName: string | null;
  reason: ListingProblemReason | "dead_end" | null;
  note: string | null;
  source: "public_report" | "handoff_dead_end";
  status: ListingReportStatus;
  createdAt: number;
  resolvedAt: number | null;
};
