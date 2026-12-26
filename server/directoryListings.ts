/**
 * The public directory's data and routes.
 *
 * Two committed datasets, both read-only at runtime:
 *  - route-audit-baseline-2026-11-11.json: the 64 listings of the Published-Route
 *    Audit, imported unchanged (spec M-4 baseline). Never edited; re-audits are new waves.
 *  - listings-2026-12-10.json: public listings researched from official and provider
 *    pages on 2026-12-10, each with its source URL and access date.
 *
 * A researched listing that covers an audit row carries its `baselineListingId`. An
 * audit row no researched listing covers is still published, from its own fields.
 * Domestic-violence and other safety listings are stored but never leave the server
 * on a public route (Privacy 5).
 */
import type { Express, Request, Response } from "express";
import { randomUUID } from "node:crypto";
import baselineData from "./data/directory/route-audit-baseline-2026-11-11.json";
import researchedData from "./data/directory/listings-2026-12-10.json";
import {
  NOT_STATED,
  PUBLIC_VERIFICATION_STATUS,
  WITHHELD_FOR_SAFETY,
  countBy,
  filterListings,
  isListingProblemReason,
  isWithheldListing,
  sanitizeListingReportNote,
  listingProvenance,
  openState,
  parseFilterQuery,
  publicListings,
  whatToBring,
  type DirectoryCategory,
  type DirectoryListing,
  type RouteAuditBaselineRow,
} from "../shared/directory";

export const ROUTE_AUDIT_BASELINE = baselineData as unknown as RouteAuditBaselineRow[];
export const RESEARCHED_LISTINGS = researchedData as unknown as DirectoryListing[];

const DOMAIN_CATEGORY: Record<string, DirectoryCategory> = {
  SHEL: "shelter",
  CES: "coordinated_entry",
  ELIG: "benefits",
  ECMCS: "health",
  BHSUD: "health",
  ID: "id_documents",
  FOOD: "food",
  LEGAL: "legal",
};

const CITY_HINTS = ["Modesto", "Ceres", "Turlock", "Riverbank", "Oakdale", "Patterson", "Newman", "Waterford", "Hughson"];

/** Publishes an audit row that no researched listing covers, using only what the audit recorded. */
export function listingFromBaseline(row: RouteAuditBaselineRow): DirectoryListing {
  const text = `${row.organization} ${row.service}`;
  const city = CITY_HINTS.find((name) => text.includes(name)) || NOT_STATED;
  const walkIn = row.intake.walkIn === 1 ? (row.intake.appointmentRequired === 1 ? "walk-in or appointment" : "yes") : row.intake.appointmentRequired === 1 ? "appointment" : NOT_STATED;
  const documents = row.documents === WITHHELD_FOR_SAFETY ? WITHHELD_FOR_SAFETY : row.documentsDisclosure === "listed" || row.documentsDisclosure === "none stated" ? row.documents : NOT_STATED;
  return {
    id: `AUD-${row.listingId}`,
    name: `${row.organization}: ${row.service}`,
    category: DOMAIN_CATEGORY[row.domain] || "health",
    extraCategories: [],
    subcategories: [row.service],
    description: "",
    address: NOT_STATED,
    city,
    zip: null,
    phone: NOT_STATED,
    hours: NOT_STATED,
    eligibility: NOT_STATED,
    documents,
    documentAlternatives: row.alternativesStated ? "The source states an alternative or help to obtain ID" : NOT_STATED,
    documentsDisclosedBeforeVisit: row.documents === WITHHELD_FOR_SAFETY ? WITHHELD_FOR_SAFETY : row.documentsDisclosure === "listed" ? "yes" : row.documentsDisclosure === "not disclosed" ? "no" : NOT_STATED,
    spanishIntake: row.spanishIntake,
    interpreterOnRequest: row.interpreterOnRequest,
    walkIn,
    cost: NOT_STATED,
    transitRoute: NOT_STATED,
    website: row.sources.provider,
    sourceUrl: row.sourceUrl,
    accessDate: row.accessDate,
    verificationStatus: PUBLIC_VERIFICATION_STATUS,
    sensitive: row.sensitive,
    baselineListingId: row.listingId,
    origin: "route-audit-2026-11-11",
    lat: null,
    lng: null,
  };
}

/** Every stored listing, safety listings included (never send this to the public). */
export function buildDirectory(researched: readonly DirectoryListing[] = RESEARCHED_LISTINGS, baseline: readonly RouteAuditBaselineRow[] = ROUTE_AUDIT_BASELINE): DirectoryListing[] {
  const covered = new Set(researched.map((listing) => listing.baselineListingId).filter(Boolean));
  const auditOnly = baseline.filter((row) => !covered.has(row.listingId)).map(listingFromBaseline);
  return [...researched, ...auditOnly];
}

export const ALL_DIRECTORY_LISTINGS = buildDirectory();
export const PUBLIC_DIRECTORY_LISTINGS = publicListings(ALL_DIRECTORY_LISTINGS);

/** Shape sent to the public: the listing plus derived open state, what-to-bring and provenance. */
export function presentListing(listing: DirectoryListing, now: Date = new Date()) {
  return { ...listing, openState: openState(listing.hours, now), whatToBring: whatToBring(listing), provenance: listingProvenance(listing, now) };
}

/** A geocoded coordinate for the map, or NaN (no pin) when the listing has none. Safety listings never carry one. */
function mapCoordinate(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : Number.NaN;
}

/**
 * Back-compatible record for the Navigator finder (Home) and older clients that read
 * /api/providers. Values the source does not state are sent as "not stated".
 */
export function toNavigatorProvider(listing: DirectoryListing) {
  const docs = Array.isArray(listing.documents) ? listing.documents.map((doc) => (doc.level === "encouraged" ? `${doc.label} (if you have it)` : doc.label)) : [];
  return {
    record_id: listing.id,
    org_name: listing.name,
    program_name: listing.subcategories.join(", "),
    city: listing.city,
    service_category: listing.category,
    phone: listing.phone,
    website: listing.website || listing.sourceUrl,
    address: listing.address,
    hours: listing.hours,
    walk_in_allowed: listing.walkIn === "yes" || listing.walkIn === "walk-in or appointment" ? "Yes" : listing.walkIn === "appointment" ? "No" : "Unknown",
    referral_required: "Unknown",
    documents_required: Array.isArray(listing.documents) && listing.documents.length === 0 ? ["None required"] : docs,
    document_alternatives: listing.documentAlternatives && listing.documentAlternatives !== NOT_STATED ? [listing.documentAlternatives] : [],
    language_access: listing.spanishIntake === "yes" ? (listing.interpreterOnRequest === "yes" ? "English; Spanish; interpreter on request" : "English; Spanish") : listing.interpreterOnRequest === "yes" ? "Interpreter on request" : "Unknown",
    ada_access: "Unknown",
    pets_policy: "Unknown",
    partners_policy: "Unknown",
    capacity_status: "Unknown",
    waitlist_status: "Unknown",
    verification_status: "unverified",
    source: "public source",
    source_url: listing.sourceUrl,
    last_verified: null,
    compiled_date: listing.accessDate,
    qr_record_id: listing.id,
    transit_feasibility: listing.transitRoute,
    service_node_cluster: "",
    referral_sources: "",
    cost: listing.cost,
    spanish_intake: listing.spanishIntake,
    lat: mapCoordinate(listing.lat),
    lng: mapCoordinate(listing.lng),
  };
}

/** Back-compatible record for /api/county-resources (CountyResourceDirectory before this change, Home guide). */
export function toCountyResource(listing: DirectoryListing) {
  return {
    id: listing.id,
    name: listing.name,
    category: listing.category,
    description: listing.description,
    phone: listing.phone,
    email: "",
    website: listing.website || "",
    address: listing.address,
    serviceArea: listing.city,
    eligibility: listing.eligibility,
    hours: listing.hours,
    sourceUrl: listing.sourceUrl,
    sourceDocument: PUBLIC_VERIFICATION_STATUS,
    recordType: listing.origin,
    extractionNote: `${PUBLIC_VERIFICATION_STATUS}; accessed ${listing.accessDate}`,
    lastVerified: null,
    accessDate: listing.accessDate,
    lat: mapCoordinate(listing.lat),
    lng: mapCoordinate(listing.lng),
  };
}

/** Minimal query surface for the report route (a mysql2 pool satisfies it). */
export interface ReportStore {
  query<T = unknown>(sql: string, params: unknown[]): Promise<[T, unknown]>;
  execute(sql: string, params: unknown[]): Promise<unknown>;
}

/** Open reports kept per listing; more are acknowledged but not stored, so the queue cannot be flooded. */
export const MAX_OPEN_REPORTS_PER_LISTING = 5;

export function registerDirectoryRoutes(app: Express, deps: { store: () => ReportStore; listings?: readonly DirectoryListing[]; now?: () => Date }) {
  const listings = () => deps.listings ?? ALL_DIRECTORY_LISTINGS;
  const now = () => (deps.now ? deps.now() : new Date());

  app.get("/api/directory/listings", (req: Request, res: Response) => {
    const filters = parseFilterQuery(req.query as Record<string, unknown>);
    const at = now();
    const visible = publicListings(listings());
    const matches = filterListings(visible, filters, at);
    res.json({
      listings: matches.map((listing) => presentListing(listing, at)),
      count: matches.length,
      total: visible.length,
      filters,
      facets: {
        category: countBy(visible, (listing) => [listing.category, ...listing.extraCategories]),
        city: countBy(visible, (listing) => listing.city),
      },
      verificationStatus: PUBLIC_VERIFICATION_STATUS,
      note: "Public listings, not staff-verified; may be out of date. Domestic-violence and other safety programs are withheld from this list.",
    });
  });

  app.get("/api/directory/listings/:id", (req: Request, res: Response) => {
    const listing = listings().find((item) => item.id === req.params.id);
    // A withheld listing answers exactly like one that does not exist.
    if (!listing || isWithheldListing(listing)) return res.status(404).json({ error: "Listing not found." });
    res.json({ listing: presentListing(listing, now()) });
  });

  /**
   * "Report a problem with this listing": anonymous, queued for the directory steward. An optional
   * short note is kept only after personal details are stripped (shared/redact.ts); nothing about
   * the reporter (account, IP, device) is stored.
   */
  app.post("/api/directory/listings/:id/report", async (req: Request, res: Response) => {
    const listing = listings().find((item) => item.id === req.params.id);
    if (!listing || isWithheldListing(listing)) return res.status(404).json({ error: "Listing not found." });
    const body = req.body as { reason?: unknown; note?: unknown } | undefined;
    const reason = body?.reason;
    if (!isListingProblemReason(reason)) return res.status(400).json({ error: "Choose what is wrong with this listing." });
    const note = sanitizeListingReportNote(body?.note, reason);
    try {
      const store = deps.store();
      const [rows] = await store.query<Array<{ count: number }>>("SELECT COUNT(*) AS count FROM work_items WHERE source_type = 'directory_listing' AND source_id = ? AND state = 'open'", [listing.id]);
      if (Number(rows?.[0]?.count || 0) < MAX_OPEN_REPORTS_PER_LISTING) {
        await store.execute(
          "INSERT INTO work_items (id, source_type, source_id, case_id, kind, owner_user_id, owner_agency_id, owner_role, owner_team, state, due_at, escalate_at, payload_json, created_at) VALUES (?, 'directory_listing', ?, NULL, 'directory_report', NULL, NULL, 'steward', NULL, 'open', NULL, NULL, ?, ?)",
          [randomUUID(), listing.id, JSON.stringify(note ? { providerId: listing.id, reason, source: "public_report", note } : { providerId: listing.id, reason, source: "public_report" }), now().getTime()]
        );
      }
      res.status(202).json({ received: true });
    } catch {
      res.status(503).json({ error: "The report could not be saved right now." });
    }
  });
}

export const DIRECTORY_RESEARCH_SOURCE = "public-research-2026-12-10";

/**
 * Copies the researched listings into directory_resources (with the 20261211 columns) so staff
 * search and handoffs can reference them. Idempotent: only missing or changed listings are written.
 */
export async function syncDirectoryListings(store: ReportStore, listings: readonly DirectoryListing[] = RESEARCHED_LISTINGS, importedAt = Date.now()) {
  if (!listings.length) return { inserted: 0 };
  // Upsert only listings that are missing or whose name, address, phone, hours or source changed,
  // so a rebuilt dataset reaches the table without rewriting every row on each cold start.
  const [rows] = await store.query<Array<{ source_id: string; name: string; address: string; phone: string; hours_text: string | null; source_url: string | null }>>(
    "SELECT source_id, name, address, phone, hours_text, source_url FROM directory_resources WHERE source = ?",
    [DIRECTORY_RESEARCH_SOURCE]
  );
  const stored = new Map((rows || []).map((row) => [row.source_id, row]));
  const changed = listings.filter((listing) => {
    const row = stored.get(listing.id);
    if (!row) return true;
    return row.name !== listing.name.slice(0, 255) || row.address !== listing.address.slice(0, 255) || row.phone !== listing.phone.slice(0, 60) ||
      (row.hours_text ?? "") !== listing.hours.slice(0, 255) || (row.source_url ?? "") !== listing.sourceUrl.slice(0, 500);
  });
  if (!changed.length) return { inserted: 0 };
  let inserted = 0;
  for (const listing of changed) {
    const zip = listing.zip || listing.address.match(/\b9\d{4}\b/)?.[0] || null;
    await store.execute(
      `INSERT INTO directory_resources
       (id, source_id, canonical_provider_id, name, category, city, zip, address, phone, verified, transit_burden, required_docs_json,
        latitude, longitude, intake_notes, access_outcome, service_notes, source, imported_at,
        language_access, interpreter_on_request, documents_json, documents_disclosed, walk_in, cost, transit_route, verification_status,
        hours_text, eligibility_text, source_url, access_date, baseline_listing_id, is_sensitive)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE, NULL, ?, NULL, NULL, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), category = VALUES(category), city = VALUES(city), zip = VALUES(zip), address = VALUES(address), phone = VALUES(phone),
        required_docs_json = VALUES(required_docs_json), service_notes = VALUES(service_notes), language_access = VALUES(language_access),
        interpreter_on_request = VALUES(interpreter_on_request), documents_json = VALUES(documents_json), documents_disclosed = VALUES(documents_disclosed),
        walk_in = VALUES(walk_in), cost = VALUES(cost), transit_route = VALUES(transit_route), verification_status = VALUES(verification_status),
        hours_text = VALUES(hours_text), eligibility_text = VALUES(eligibility_text), source_url = VALUES(source_url), access_date = VALUES(access_date),
        baseline_listing_id = VALUES(baseline_listing_id), is_sensitive = VALUES(is_sensitive)`,
      [
        randomUUID(), listing.id, listing.id, listing.name.slice(0, 255), listing.category, listing.city, zip, listing.address.slice(0, 255), listing.phone.slice(0, 60),
        JSON.stringify(Array.isArray(listing.documents) ? listing.documents.map((doc) => doc.label) : []), listing.description || null, DIRECTORY_RESEARCH_SOURCE, importedAt,
        listing.spanishIntake, listing.interpreterOnRequest, JSON.stringify(listing.documents), listing.documentsDisclosedBeforeVisit, listing.walkIn, listing.cost.slice(0, 160),
        listing.transitRoute.slice(0, 160), listing.verificationStatus, listing.hours.slice(0, 255), listing.eligibility, listing.sourceUrl.slice(0, 500), listing.accessDate,
        listing.baselineListingId, isWithheldListing(listing),
      ]
    );
    inserted += 1;
  }
  return { inserted };
}
