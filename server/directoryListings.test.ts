import { createServer, type Server } from "node:http";
import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DIRECTORY_CATEGORIES, isWithheldListing, type DirectoryListing } from "../shared/directory";
import { ALL_DIRECTORY_LISTINGS, MAX_OPEN_REPORTS_PER_LISTING, RESEARCHED_LISTINGS, ROUTE_AUDIT_BASELINE, registerDirectoryRoutes, type ReportStore } from "./directoryListings";

describe("directory data", () => {
  it("keeps the 64-row 2026-11-11 audit baseline unchanged in size", () => {
    expect(ROUTE_AUDIT_BASELINE).toHaveLength(64);
    expect(new Set(ROUTE_AUDIT_BASELINE.map((row) => row.listingId)).size).toBe(64);
    expect(ROUTE_AUDIT_BASELINE.map((row) => row.listingId)).toEqual(Array.from({ length: 64 }, (_, index) => `L${String(index + 1).padStart(2, "0")}`));
  });

  it("gives every researched listing a stable ID, a category, a source URL and an access date", () => {
    const ids = RESEARCHED_LISTINGS.map((listing) => listing.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const listing of RESEARCHED_LISTINGS) {
      expect(listing.id).toMatch(/^ZS-D-\d{4}$/);
      expect(DIRECTORY_CATEGORIES).toContain(listing.category);
      expect(listing.sourceUrl).toMatch(/^https?:\/\//);
      expect(listing.accessDate).toMatch(/^2026-\d{2}-\d{2}$/);
      expect(listing.verificationStatus).toBe("public source, not staff-verified");
    }
  });

  it("maps researched listings onto real audit rows, at most one each", () => {
    const baselineIds = new Set(ROUTE_AUDIT_BASELINE.map((row) => row.listingId));
    const mapped = RESEARCHED_LISTINGS.map((listing) => listing.baselineListingId).filter((id): id is string => Boolean(id));
    for (const id of mapped) expect(baselineIds.has(id)).toBe(true);
    expect(new Set(mapped).size).toBe(mapped.length);
    // Every audit row is in the directory once: as its researched listing or as an audit-only listing.
    const covered = new Set(ALL_DIRECTORY_LISTINGS.map((listing) => listing.baselineListingId).filter(Boolean));
    expect(covered.size).toBe(64);
  });

  it("stores domestic-violence listings with documents withheld", () => {
    const dv = RESEARCHED_LISTINGS.filter((listing) => listing.category === "dv");
    expect(dv.length).toBeGreaterThan(0);
    for (const listing of dv) {
      expect(listing.sensitive).toBe(true);
      expect(listing.documents).toBe("withheld for safety");
    }
  });
});

type Inserted = { sql: string; params: unknown[] };

function fakeStore(openCount = 0) {
  const inserted: Inserted[] = [];
  const store: ReportStore = {
    async query<T>() { return [[{ count: openCount }] as unknown as T, undefined] as unknown as [T, unknown]; },
    async execute(sql: string, params: unknown[]) { inserted.push({ sql, params }); return {}; },
  } as unknown as ReportStore;
  return { store, inserted };
}

const fixture: DirectoryListing[] = [
  ...RESEARCHED_LISTINGS.filter((listing) => !listing.sensitive).slice(0, 3),
  ...RESEARCHED_LISTINGS.filter((listing) => listing.sensitive),
];
const hidden = fixture.filter((listing) => isWithheldListing(listing));
const visible = fixture.filter((listing) => !isWithheldListing(listing));

let server: Server;
let base = "";
let current = fakeStore();

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  registerDirectoryRoutes(app, { store: () => current.store, listings: fixture, now: () => new Date("2026-12-14T18:00:00Z") });
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe("public directory routes", () => {
  it("lists only public listings, even when asked for the dv category", async () => {
    expect(hidden.length).toBeGreaterThan(0);
    const all = await (await fetch(`${base}/api/directory/listings`)).json() as { listings: Array<{ id: string }>; total: number };
    expect(all.total).toBe(visible.length);
    const ids = all.listings.map((listing) => listing.id);
    for (const listing of hidden) expect(ids).not.toContain(listing.id);
    const dv = await (await fetch(`${base}/api/directory/listings?category=dv`)).json() as { listings: unknown[]; facets: { category: Record<string, number> } };
    expect(dv.listings.length).toBe(0);
    expect(dv.facets.category.dv).toBeUndefined();
    expect(JSON.stringify(dv)).not.toContain(hidden[0].phone);
  });

  it("answers a hidden listing exactly like a missing one", async () => {
    const hiddenResponse = await fetch(`${base}/api/directory/listings/${hidden[0].id}`);
    const missingResponse = await fetch(`${base}/api/directory/listings/ZS-D-0000`);
    expect(hiddenResponse.status).toBe(404);
    expect(await hiddenResponse.json()).toEqual(await missingResponse.json());
    const shown = await fetch(`${base}/api/directory/listings/${visible[0].id}`);
    expect(shown.status).toBe(200);
  });
});

describe("report a problem route", () => {
  const post = (id: string, body: unknown) => fetch(`${base}/api/directory/listings/${id}/report`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  it("queues a steward work item with listing id and reason only when no note is given", async () => {
    current = fakeStore(0);
    const response = await post(visible[0].id, { reason: "hours" });
    expect(response.status).toBe(202);
    expect(current.inserted).toHaveLength(1);
    expect(current.inserted[0].sql).toContain("directory_report");
    const payload = JSON.parse(String(current.inserted[0].params[2]));
    expect(payload).toEqual({ providerId: visible[0].id, reason: "hours", source: "public_report" });
  });

  it("keeps an optional short note only after personal details are stripped", async () => {
    current = fakeStore(0);
    const response = await post(visible[0].id, { reason: "hours", note: `Closes at 3 now. Call me at 209-555-0142 or me@example.com ${"x".repeat(400)}` });
    expect(response.status).toBe(202);
    const payload = JSON.parse(String(current.inserted[0].params[2]));
    expect(payload.note.startsWith("Closes at 3 now. Call me at [removed] or [removed]")).toBe(true);
    expect(payload.note.length).toBeLessThanOrEqual(280);
    expect(payload).not.toHaveProperty("reporter");
  });

  it("keeps a corrected phone number on a wrong-phone report", async () => {
    current = fakeStore(0);
    await post(visible[0].id, { reason: "phone", note: "Correct number is (209) 555-0100" });
    expect(JSON.parse(String(current.inserted[0].params[2])).note).toBe("Correct number is (209) 555-0100");
  });

  it("rejects an unknown reason", async () => {
    current = fakeStore(0);
    expect((await post(visible[0].id, { reason: "spam" })).status).toBe(400);
    expect(current.inserted).toHaveLength(0);
  });

  it("refuses reports on hidden listings", async () => {
    current = fakeStore(0);
    expect((await post(hidden[0].id, { reason: "phone" })).status).toBe(404);
    expect(current.inserted).toHaveLength(0);
  });

  it("acknowledges but does not store past the per-listing cap", async () => {
    current = fakeStore(MAX_OPEN_REPORTS_PER_LISTING);
    expect((await post(visible[0].id, { reason: "closed" })).status).toBe(202);
    expect(current.inserted).toHaveLength(0);
  });
});
