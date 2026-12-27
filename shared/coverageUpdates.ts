/**
 * Monthly "Coverage updates": plain-language reminders about Medi-Cal managed care in Stanislaus,
 * San Joaquin and Merced (HPSJ, Health Net, Medi-Cal/DHCS, CalAIM). One edition per month lives in
 * shared/coverage-updates/YYYY-MM.json and is registered in shared/coverage-updates/index.ts.
 *
 * Rules the validator enforces (see docs/coverage-updates-runbook.md):
 * - every item cites an official source over https (state, county, federal, or the plan itself);
 * - every item was checked for this edition: checked_at is no later than the edition's published_at
 *   and no earlier than CHECK_WINDOW_DAYS before the first day of the edition month, so an item
 *   carried forward from last month must be checked again;
 * - English and Spanish are both present for title, summary and action, and each stays short.
 */

export const COVERAGE_PLANS = ["HPSJ", "Health Net", "Medi-Cal (DHCS)", "CalAIM"] as const;
export type CoveragePlan = (typeof COVERAGE_PLANS)[number];

export const COVERAGE_CATEGORIES = ["renewal reminder", "benefit change", "policy update", "deadline", "plan change"] as const;
export type CoverageCategory = (typeof COVERAGE_CATEGORIES)[number];

export const COVERAGE_COUNTIES = ["Stanislaus", "San Joaquin", "Merced"] as const;
export type CoverageCounty = (typeof COVERAGE_COUNTIES)[number];

export type Bilingual = { en: string; es: string };

export type CoverageItem = {
  id: string;
  plan: CoveragePlan;
  category: CoverageCategory;
  title: Bilingual;
  summary: Bilingual;
  /** "What to do" */
  action: Bilingual;
  /** ISO date (YYYY-MM-DD) the change takes effect or the deadline falls, or null for a standing reminder. */
  effective_date: string | null;
  counties: CoverageCounty[];
  source_url: string;
  source_name: string;
  /** ISO date the source page was opened and the item checked against it. */
  checked_at: string;
  more_sources?: Array<{ name: string; url: string }>;
};

export type CoverageEdition = {
  schema_version: 1;
  /** YYYY-MM */
  edition: string;
  /** ISO date the edition went live. */
  published_at: string;
  counties: CoverageCounty[];
  title: Bilingual;
  intro: Bilingual;
  /** Status of the Spanish text; stays "needs a human check" until a fluent reader signs off. */
  spanish_review: string;
  items: CoverageItem[];
};

/** How far before the edition month an item's check may be (covers prep in the prior month). */
export const CHECK_WINDOW_DAYS = 45;
export const MAX_TITLE = 90;
export const MAX_SUMMARY = 480;
export const MAX_ACTION = 260;
export const MAX_ITEMS = 25;

/**
 * Official sources only. A host passes when it is one of these or a subdomain of one.
 * State and county government (*.ca.gov, county sites), federal (*.gov), and the plans' own sites.
 */
export const OFFICIAL_SOURCE_DOMAINS = [
  "ca.gov", // DHCS (dhcs.ca.gov), Medi-Cal provider site, keepwhatmatters.ca.gov, CHHS, county .ca.gov sites
  "medi-cal.ca.gov",
  "medicaid.gov",
  "cms.gov",
  "congress.gov",
  "hhs.gov",
  "hpsj.com", // Health Plan of San Joaquin / Mountain Valley Health Plan
  "mvhp.com",
  "healthnet.com",
  "healthnetcalifornia.com",
  "thealliance.health", // Central California Alliance for Health (Merced)
  "stanworks.com", // Stanislaus County Community Services Agency
  "csa-stanislaus.com",
  "stancounty.com",
  "sjgov.org", // San Joaquin County
  "sjchsa.org", // San Joaquin County Human Services Agency
  "countyofmerced.com", // Merced County
  "benefitscal.com",
] as const;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const ID = /^[a-z0-9][a-z0-9-]{2,79}$/;

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return parsed.getUTCFullYear() === y && parsed.getUTCMonth() === m - 1 && parsed.getUTCDate() === d;
}

export function isOfficialSourceUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return OFFICIAL_SOURCE_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

const dayNumber = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86_400_000;

/** The earliest checked_at an item may carry in this edition. */
export function earliestCheckDate(edition: string) {
  const start = Date.UTC(Number(edition.slice(0, 4)), Number(edition.slice(5, 7)) - 1, 1);
  return new Date(start - CHECK_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
}

function bilingualErrors(value: unknown, field: string, max: number): string[] {
  if (!value || typeof value !== "object") return [`${field} must have en and es`];
  const errors: string[] = [];
  for (const lang of ["en", "es"] as const) {
    const text = (value as Record<string, unknown>)[lang];
    if (typeof text !== "string" || !text.trim()) errors.push(`${field}.${lang} is missing`);
    else if (text.length > max) errors.push(`${field}.${lang} is longer than ${max} characters`);
  }
  const { en, es } = value as Record<string, unknown>;
  if (typeof en === "string" && en.trim() && en === es) errors.push(`${field}.es is the same as English (not translated)`);
  return errors;
}

/** Every problem with one item, as plain messages. Empty when the item is valid for this edition. */
export function validateCoverageItem(item: unknown, edition: Pick<CoverageEdition, "edition" | "published_at">): string[] {
  if (!item || typeof item !== "object") return ["item is not an object"];
  const entry = item as Record<string, unknown>;
  const label = typeof entry.id === "string" ? entry.id : "(no id)";
  const errors: string[] = [];
  if (typeof entry.id !== "string" || !ID.test(entry.id)) errors.push("id must be lowercase letters, digits and dashes");
  if (!(COVERAGE_PLANS as readonly unknown[]).includes(entry.plan)) errors.push(`plan must be one of ${COVERAGE_PLANS.join(", ")}`);
  if (!(COVERAGE_CATEGORIES as readonly unknown[]).includes(entry.category)) errors.push(`category must be one of ${COVERAGE_CATEGORIES.join(", ")}`);
  errors.push(...bilingualErrors(entry.title, "title", MAX_TITLE), ...bilingualErrors(entry.summary, "summary", MAX_SUMMARY), ...bilingualErrors(entry.action, "action", MAX_ACTION));
  if (entry.effective_date !== null && !isIsoDate(entry.effective_date)) errors.push("effective_date must be YYYY-MM-DD or null");
  if (entry.category === "deadline" && entry.effective_date === null) errors.push("a deadline needs an effective_date");
  if (!Array.isArray(entry.counties) || !entry.counties.length || entry.counties.some((county) => !(COVERAGE_COUNTIES as readonly unknown[]).includes(county))) errors.push(`counties must list one or more of ${COVERAGE_COUNTIES.join(", ")}`);
  if (!isOfficialSourceUrl(entry.source_url)) errors.push("source_url must be an https link to an official source (state, county, federal, or the plan)");
  if (typeof entry.source_name !== "string" || !entry.source_name.trim()) errors.push("source_name is missing");
  if (entry.more_sources !== undefined) {
    if (!Array.isArray(entry.more_sources)) errors.push("more_sources must be a list");
    else for (const source of entry.more_sources as Array<Record<string, unknown>>) {
      if (!source || typeof source.name !== "string" || !source.name.trim() || !isOfficialSourceUrl(source.url)) errors.push("each of more_sources needs a name and an official https url");
    }
  }
  if (!isIsoDate(entry.checked_at)) errors.push("checked_at must be YYYY-MM-DD");
  else {
    if (isIsoDate(edition.published_at) && dayNumber(entry.checked_at) > dayNumber(edition.published_at)) errors.push("checked_at is after the edition's published_at");
    if (MONTH.test(edition.edition) && entry.checked_at < earliestCheckDate(edition.edition)) errors.push(`checked_at is older than this edition allows (${earliestCheckDate(edition.edition)} or later); check the source again`);
  }
  return errors.map((message) => `${label}: ${message}`);
}

/** Every problem with one edition. Empty when the edition is valid. */
export function validateCoverageEdition(value: unknown): string[] {
  if (!value || typeof value !== "object") return ["edition is not an object"];
  const edition = value as Record<string, unknown>;
  const errors: string[] = [];
  if (edition.schema_version !== 1) errors.push("schema_version must be 1");
  if (typeof edition.edition !== "string" || !MONTH.test(edition.edition)) errors.push("edition must be YYYY-MM");
  if (!isIsoDate(edition.published_at)) errors.push("published_at must be YYYY-MM-DD");
  if (!Array.isArray(edition.counties) || !edition.counties.length) errors.push("counties must be a non-empty list");
  errors.push(...bilingualErrors(edition.title, "title", MAX_TITLE), ...bilingualErrors(edition.intro, "intro", MAX_SUMMARY));
  if (typeof edition.spanish_review !== "string" || !edition.spanish_review.trim()) errors.push("spanish_review must say whether a person checked the Spanish");
  if (!Array.isArray(edition.items) || !edition.items.length) errors.push("items must be a non-empty list");
  else {
    if (edition.items.length > MAX_ITEMS) errors.push(`keep an edition to ${MAX_ITEMS} items or fewer`);
    const ids = new Set<string>();
    for (const item of edition.items) {
      const id = (item as { id?: unknown })?.id;
      if (typeof id === "string") {
        if (ids.has(id)) errors.push(`${id}: duplicate id`);
        ids.add(id);
      }
      errors.push(...validateCoverageItem(item, { edition: String(edition.edition), published_at: String(edition.published_at) }));
    }
  }
  return errors;
}

/** Newest first. */
export function sortEditions(editions: readonly CoverageEdition[]) {
  return [...editions].sort((a, b) => b.edition.localeCompare(a.edition));
}

/** The edition to show first: the newest one already published (published_at on or before today), else the newest. */
export function currentEdition(editions: readonly CoverageEdition[], today: string): CoverageEdition | null {
  const sorted = sortEditions(editions);
  return sorted.find((edition) => edition.published_at <= today) ?? sorted[0] ?? null;
}

export function filterCoverageItems(items: readonly CoverageItem[], plan: CoveragePlan | "all") {
  return plan === "all" ? [...items] : items.filter((item) => item.plan === plan);
}

/** Items with a date first (soonest first), then standing reminders, keeping file order among equals. */
export function orderCoverageItems(items: readonly CoverageItem[]) {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const ad = a.item.effective_date, bd = b.item.effective_date;
      if (ad && bd && ad !== bd) return ad.localeCompare(bd);
      if (ad && !bd) return -1;
      if (!ad && bd) return 1;
      return a.index - b.index;
    })
    .map(({ item }) => item);
}

/** A dated item can go on a calendar when its date is today or later. */
export function isCalendarable(item: CoverageItem, today: string) {
  return Boolean(item.effective_date && item.effective_date >= today);
}

/** Local YYYY-MM-DD for a Date (the person's own calendar day). */
export function localIsoDate(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
