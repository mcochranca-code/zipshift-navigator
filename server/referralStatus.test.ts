import { createServer, type Server } from "node:http";
import express from "express";
import { afterEach, describe, expect, it } from "vitest";
import { DatabaseWindowLimiter, LOOKUP_MAX_PER_WINDOW, LOOKUP_WINDOW_MS, MemoryWindowLimiter, createReferralStatusHandler, lookupBucketKey, type LookupDb } from "./referralStatus";
import { NOT_FOUND_RESPONSE, coarseReferralStatus, normalizeReferralCode, referralStatusFromRow } from "../shared/referralStatus";

const REAL_CODE = "CASE-2026-1A2B3C";
const CASE_ROW = { status: "in_progress", access_outcome: null, updated_at: Date.UTC(2026, 11, 7, 18, 30), client_name: "Should never leak", resolution_notes: "provider note" };

/** Fake database: one known case, and an in-memory rate-limit table. */
function fakeDb() {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const limits = new Map<string, { window_start: number; request_count: number }>();
  const db: LookupDb = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (/FROM referral_cases/.test(sql)) return [params[0] === REAL_CODE ? [CASE_ROW] : [], []];
      if (/FROM referral_status_lookup_limits/.test(sql)) { const row = limits.get(String(params[0])); return [row ? [row] : [], []]; }
      return [[], []];
    },
    async execute(sql, params = []) {
      queries.push({ sql, params });
      if (/INSERT INTO referral_status_lookup_limits/.test(sql)) {
        const [key, start] = params as [string, number];
        const row = limits.get(key);
        limits.set(key, row && row.window_start === start ? { window_start: start, request_count: row.request_count + 1 } : { window_start: start, request_count: 1 });
      }
      return [[], []];
    },
  };
  return { db, queries, limits };
}

let server: Server | undefined;
afterEach(() => new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve())));

async function serve(handler: ReturnType<typeof createReferralStatusHandler>) {
  const app = express();
  app.set("trust proxy", 1);
  app.get("/api/referrals/status/:code", handler);
  server = createServer(app);
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return `http://127.0.0.1:${address.port}`;
}

async function lookup(base: string, code: string, ip = "203.0.113.7") {
  const response = await fetch(`${base}/api/referrals/status/${encodeURIComponent(code)}`, { headers: { "x-forwarded-for": ip } });
  return { status: response.status, headers: response.headers, text: await response.text() };
}

describe("referral code helpers", () => {
  it("normalizes what people type and rejects anything that can't be a code", () => {
    expect(normalizeReferralCode(" case-2026-1a2b3c ")).toBe(REAL_CODE);
    expect(normalizeReferralCode("CASE 2026 1A2B3C")).toBe(REAL_CODE);
    expect(normalizeReferralCode("case20261a2b3c")).toBe(REAL_CODE);
    expect(normalizeReferralCode("CASE-2026-1A2B3O")).toBe("CASE-2026-1A2B30");
    for (const bad of ["", "CASE-2026-1A2B3", "CASE-2026-1A2B3CD", "CASE-26-1A2B3C", "CASE-2026-ZZZZZZ", "1' OR '1'='1", "x".repeat(200), null, 42]) {
      expect(normalizeReferralCode(bad as unknown), String(bad)).toBeNull();
    }
  });

  it("maps case states to four coarse states only", () => {
    expect(coarseReferralStatus({ status: "new" })).toBe("received");
    expect(coarseReferralStatus({ status: "pending" })).toBe("in_progress");
    expect(coarseReferralStatus({ status: "in_progress" })).toBe("in_progress");
    expect(coarseReferralStatus({ status: "denied" })).toBe("outcome_recorded");
    expect(coarseReferralStatus({ status: "new", access_outcome: "not_connected" })).toBe("outcome_recorded");
    expect(coarseReferralStatus({ status: "something_new" })).toBe("received");
    expect(referralStatusFromRow(CASE_ROW)).toEqual({ status: "in_progress", lastUpdated: "2026-12-07" });
  });
});

describe("GET /api/referrals/status/:code", () => {
  it("returns only a coarse status and the day, never names or notes", async () => {
    const { db } = fakeDb();
    const base = await serve(createReferralStatusHandler({ db, limiter: new MemoryWindowLimiter() }));
    const response = await lookup(base, "case-2026-1a2b3c");
    expect(response.status).toBe(200);
    expect(JSON.parse(response.text)).toEqual({ status: "in_progress", lastUpdated: "2026-12-07" });
    expect(response.text).not.toMatch(/leak|provider note|client/i);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("gives malformed and unknown codes a byte-identical answer, and queries the database for both", async () => {
    const { db, queries } = fakeDb();
    const base = await serve(createReferralStatusHandler({ db, limiter: new MemoryWindowLimiter(100) }));
    const unknown = await lookup(base, "CASE-2026-FFFFFF");
    const malformed = await lookup(base, "not-a-code");
    const injection = await lookup(base, "CASE-2026-1A2B3C' OR 1=1 --");
    const tooLong = await lookup(base, `CASE-2026-1A2B3C${"0".repeat(60)}`);
    for (const response of [unknown, malformed, injection, tooLong]) {
      expect(response.status).toBe(200);
      expect(response.text).toBe(unknown.text);
    }
    expect(JSON.parse(unknown.text)).toEqual(NOT_FOUND_RESPONSE);
    // Same work for every input: one parameterized case lookup each, never the raw input.
    const caseQueries = queries.filter((query) => /FROM referral_cases/.test(query.sql));
    expect(caseQueries).toHaveLength(4);
    for (const query of caseQueries) expect(String(query.params[0])).toMatch(/^CASE-\d{4}-[0-9A-F]{6}$/);
  });

  it("rate-limits per client IP and answers 429 with Retry-After", async () => {
    const { db } = fakeDb();
    let now = Date.UTC(2026, 11, 8, 12, 0, 30);
    const base = await serve(createReferralStatusHandler({ db, limiter: new DatabaseWindowLimiter(db, LOOKUP_MAX_PER_WINDOW, LOOKUP_WINDOW_MS, () => 1), now: () => now }));
    for (let index = 0; index < LOOKUP_MAX_PER_WINDOW; index += 1) {
      expect((await lookup(base, `CASE-2026-00000${index % 10}`)).status).toBe(200);
    }
    const blocked = await lookup(base, REAL_CODE);
    expect(blocked.status).toBe(429);
    expect(JSON.parse(blocked.text)).toMatchObject({ status: "rate_limited" });
    expect(blocked.text).not.toMatch(/in_progress/);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    // Another address is not affected.
    expect((await lookup(base, REAL_CODE, "198.51.100.9")).status).toBe(200);
    // The next window opens again.
    now += LOOKUP_WINDOW_MS;
    expect((await lookup(base, REAL_CODE)).status).toBe(200);
  });

  it("shares the limit across instances through the database and never stores raw IPs", async () => {
    const { db, limits } = fakeDb();
    const now = Date.UTC(2026, 11, 8, 12, 0, 0);
    const instanceA = new DatabaseWindowLimiter(db, 3, LOOKUP_WINDOW_MS, () => 1);
    const instanceB = new DatabaseWindowLimiter(db, 3, LOOKUP_WINDOW_MS, () => 1);
    const key = lookupBucketKey("203.0.113.7", now, "test-salt-test-salt");
    expect((await instanceA.take(key, now)).allowed).toBe(true);
    expect((await instanceB.take(key, now)).allowed).toBe(true);
    expect((await instanceA.take(key, now)).allowed).toBe(true);
    expect((await instanceB.take(key, now)).allowed).toBe(false);
    for (const bucket of limits.keys()) expect(bucket).not.toContain("203.0.113.7");
    expect(lookupBucketKey("203.0.113.7", now, "s".repeat(20))).not.toBe(lookupBucketKey("203.0.113.7", now + 86_400_000, "s".repeat(20)));
  });

  it("still limits when the database write fails", async () => {
    const failing: LookupDb = { query: async () => { throw new Error("down"); }, execute: async () => { throw new Error("down"); } };
    const limiter = new DatabaseWindowLimiter(failing, 2);
    const now = Date.now();
    expect((await limiter.take("k", now)).allowed).toBe(true);
    expect((await limiter.take("k", now)).allowed).toBe(true);
    expect((await limiter.take("k", now)).allowed).toBe(false);
  });
});
