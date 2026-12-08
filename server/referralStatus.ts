import { createHash, randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import { NOT_FOUND_RESPONSE, REFERRAL_CODE_MAX_LENGTH, normalizeReferralCode, referralStatusFromRow } from "../shared/referralStatus";

/**
 * Public referral status lookup (brief (c)5): GET /api/referrals/status/:code.
 *
 * - Coarse status and day only (shared/referralStatus.ts).
 * - Malformed and unknown codes get the identical 200 answer, and both still
 *   run the same database lookup, so neither the body nor the timing tells a
 *   well-formed code from a real one.
 * - Rate limited per client IP with a fixed window kept in the database, so the
 *   limit holds across serverless instances. An in-memory window backs it up
 *   when the database write fails. Raw IPs are never stored: the bucket key is
 *   a salted SHA-256 of the IP and the window's day.
 */

export const LOOKUP_WINDOW_MS = 15 * 60 * 1000;
export const LOOKUP_MAX_PER_WINDOW = 10;
const PRUNE_AFTER_MS = 24 * 60 * 60 * 1000;
/** Looked up when the input can't be a code, so invalid input costs the same query. */
const PLACEHOLDER_CODE = "CASE-0000-000000";

type QueryResult = [unknown, unknown];
export type LookupDb = {
  query: (sql: string, params?: unknown[]) => Promise<QueryResult>;
  execute: (sql: string, params?: unknown[]) => Promise<QueryResult>;
};

export type LimitDecision = { allowed: boolean; remaining: number; retryAfterSeconds: number };

let processSalt: string | null = null;
function lookupSalt() {
  const configured = process.env.RATE_LIMIT_SALT || process.env.RESEARCH_PSEUDONYM_SECRET;
  if (configured && configured.length >= 16) return configured;
  // Without a configured salt each instance uses its own; the limit still holds per instance.
  processSalt ??= randomBytes(32).toString("hex");
  return processSalt;
}

/** Salted, day-scoped hash of the client address. Keys from different days can't be linked. */
export function lookupBucketKey(ip: string, nowMs: number, salt = lookupSalt()) {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  return createHash("sha256").update(`${salt}|referral-status|${day}|${ip}`).digest("hex").slice(0, 48);
}

export function windowStart(nowMs: number, windowMs = LOOKUP_WINDOW_MS) {
  return Math.floor(nowMs / windowMs) * windowMs;
}

/** Fixed-window counter in process memory. Used on its own in tests and as a fallback. */
export class MemoryWindowLimiter {
  private readonly hits = new Map<string, { start: number; count: number }>();
  constructor(private readonly max = LOOKUP_MAX_PER_WINDOW, private readonly windowMs = LOOKUP_WINDOW_MS) {}

  take(key: string, nowMs: number): LimitDecision {
    const start = windowStart(nowMs, this.windowMs);
    const current = this.hits.get(key);
    const entry = current && current.start === start ? current : { start, count: 0 };
    entry.count += 1;
    this.hits.set(key, entry);
    if (this.hits.size > 5000) {
      this.hits.forEach((value, bucket) => { if (value.start < start) this.hits.delete(bucket); });
    }
    return decision(entry.count, start, nowMs, this.max, this.windowMs);
  }
}

function decision(count: number, start: number, nowMs: number, max: number, windowMs: number): LimitDecision {
  const allowed = count <= max;
  return { allowed, remaining: Math.max(0, max - count), retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((start + windowMs - nowMs) / 1000)) };
}

/** Fixed-window counter shared by every serverless instance through the database. */
export class DatabaseWindowLimiter {
  private readonly fallback: MemoryWindowLimiter;
  constructor(private readonly db: LookupDb, private readonly max = LOOKUP_MAX_PER_WINDOW, private readonly windowMs = LOOKUP_WINDOW_MS, private readonly random = Math.random) {
    this.fallback = new MemoryWindowLimiter(max, windowMs);
  }

  async take(key: string, nowMs: number): Promise<LimitDecision> {
    // The in-memory window always counts too, so a burst against one warm instance is cut off
    // even if the database is slow or unavailable.
    const local = this.fallback.take(key, nowMs);
    if (!local.allowed) return local;
    const start = windowStart(nowMs, this.windowMs);
    try {
      // Assignments run left to right: request_count reads the old window_start.
      await this.db.execute(
        `INSERT INTO referral_status_lookup_limits (bucket_key, window_start, request_count, updated_at)
         VALUES (?, ?, 1, ?)
         ON DUPLICATE KEY UPDATE request_count = IF(window_start = VALUES(window_start), request_count + 1, 1),
           window_start = VALUES(window_start), updated_at = VALUES(updated_at)`,
        [key, start, nowMs]
      );
      const [rows] = await this.db.query("SELECT window_start, request_count FROM referral_status_lookup_limits WHERE bucket_key = ? LIMIT 1", [key]);
      const row = (rows as Array<{ window_start: unknown; request_count: unknown }>)[0];
      const count = row && Number(row.window_start) === start ? Number(row.request_count) : 1;
      if (this.random() < 0.02) {
        void this.db.execute("DELETE FROM referral_status_lookup_limits WHERE updated_at < ?", [nowMs - PRUNE_AFTER_MS]).catch(() => undefined);
      }
      return decision(count, start, nowMs, this.max, this.windowMs);
    } catch {
      return local;
    }
  }
}

export type ReferralStatusDeps = {
  db: LookupDb;
  limiter: { take: (key: string, nowMs: number) => LimitDecision | Promise<LimitDecision> };
  now?: () => number;
};

export function clientAddress(req: Request) {
  return (req.ip || req.socket?.remoteAddress || "unknown").replace(/^::ffff:/, "");
}

export function createReferralStatusHandler(deps: ReferralStatusDeps) {
  const now = deps.now ?? Date.now;
  return async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const nowMs = now();
    const limit = await deps.limiter.take(lookupBucketKey(clientAddress(req), nowMs), nowMs);
    res.setHeader("RateLimit-Limit", String(LOOKUP_MAX_PER_WINDOW));
    res.setHeader("RateLimit-Remaining", String(limit.remaining));
    if (!limit.allowed) {
      res.setHeader("Retry-After", String(limit.retryAfterSeconds));
      return res.status(429).json({ status: "rate_limited", retryAfterSeconds: limit.retryAfterSeconds });
    }
    const raw = typeof req.params.code === "string" ? req.params.code : "";
    const code = raw.length <= REFERRAL_CODE_MAX_LENGTH ? normalizeReferralCode(raw) : null;
    const [rows] = await deps.db.query(
      "SELECT status, access_outcome, updated_at FROM referral_cases WHERE case_number = ? LIMIT 1",
      [code ?? PLACEHOLDER_CODE]
    );
    const row = code ? (rows as Array<{ status?: unknown; access_outcome?: unknown; updated_at?: unknown }>)[0] : undefined;
    return res.status(200).json(row ? referralStatusFromRow(row) : { ...NOT_FOUND_RESPONSE });
  };
}
