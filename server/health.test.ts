import { createServer, type Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createZipShiftApp } from "./index";
import { closeMySqlPool } from "./db/pool";
import { resetDatabaseReadiness } from "./db/readiness";
import { resetDualDatabase } from "./db/dualDatabase";
import { isServerModuleReady } from "./index";

/**
 * Serverless-safety behavior that needs no database: /api/health always answers 200 JSON,
 * database-backed routes answer 503 JSON when the database is unconfigured, and research and
 * export routes fail closed without a 32+ byte RESEARCH_PSEUDONYM_SECRET.
 */
const DB_VARS = ["LEGACY_DATABASE_URL", "COCKROACH_DATABASE_URL", "DB_MODE", "DATABASE_URL", "DB_HOST", "DB_PORT", "DB_USER", "DB_PASSWORD", "DB_NAME", "DB_SSL", "RESEARCH_PSEUDONYM_SECRET", "DEMO_SEED"] as const;
const saved: Record<string, string | undefined> = {};
let server: Server;
let baseUrl = "";

async function get(path: string, init: RequestInit = {}) {
  const response = await fetch(`${baseUrl}${path}`, init);
  return { status: response.status, type: response.headers.get("content-type") || "", body: await response.json() as Record<string, unknown> };
}

beforeAll(async () => {
  for (const name of DB_VARS) saved[name] = process.env[name];
  const app = await createZipShiftApp({ serveStatic: false });
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server did not bind to a TCP port.");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

beforeEach(async () => {
  for (const name of DB_VARS) delete process.env[name];
  await closeMySqlPool();
  resetDatabaseReadiness();
  resetDualDatabase();
});

afterEach(async () => {
  await closeMySqlPool();
  resetDatabaseReadiness();
});

afterAll(async () => {
  for (const name of DB_VARS) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("/api/health", () => {
  it("answers 200 JSON with db:unconfigured when no database is set", async () => {
    const response = await get("/api/health");
    expect(response.status).toBe(200);
    expect(response.type).toMatch(/application\/json/);
    expect(response.body).toMatchObject({ ok: true, db: "unconfigured", researchExports: "disabled", demoSeed: false });
  });

  it("reports db:error (still 200) when the configured database is unreachable", async () => {
    Object.assign(process.env, { DB_HOST: "127.0.0.1", DB_PORT: "1", DB_USER: "u", DB_PASSWORD: "p", DB_NAME: "n" });
    const response = await get("/api/health");
    expect(response.status).toBe(200);
    expect(response.body.db).toBe("error");
  });

  it("reports research exports enabled once a 32-byte secret is set", async () => {
    process.env.RESEARCH_PSEUDONYM_SECRET = "a".repeat(32);
    expect((await get("/api/health")).body.researchExports).toBe("enabled");
  });
});

describe("database gate", () => {
  it("answers 503 JSON instead of crashing when the database is unconfigured", async () => {
    for (const path of ["/api/cases/mine", "/api/directory", "/api/setup/status", "/api/auth/me"]) {
      const response = await get(path);
      expect(response.status, path).toBe(503);
      expect(response.body).toMatchObject({ code: "db_unconfigured" });
    }
    const login = await fetch(`${baseUrl}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "a@example.org", password: "x" }) });
    expect(login.status).toBe(503);
  });

  it("answers 503 db_misconfigured for incomplete database settings", async () => {
    process.env.DB_HOST = "db.example.com";
    const response = await get("/api/setup/status");
    expect(response.status).toBe(503);
    expect(response.body.code).toBe("db_misconfigured");
  });

  it("answers 503 db_unavailable when the database cannot be reached", async () => {
    Object.assign(process.env, { DB_HOST: "127.0.0.1", DB_PORT: "1", DB_USER: "u", DB_PASSWORD: "p", DB_NAME: "n" });
    const response = await get("/api/setup/status");
    expect(response.status).toBe(503);
    expect(response.body.code).toBe("db_unavailable");
  });

  it("keeps bundled reference data available without a database", async () => {
    for (const path of ["/api/providers", "/api/coverage/zips", "/api/emergency-resources", "/api/county-resources"]) {
      expect((await fetch(`${baseUrl}${path}`)).status, path).toBe(200);
    }
  });
});

describe("research secret fail-closed", () => {
  const gated = ["/api/research/studies", "/api/research/access-outcomes", "/api/research/access-outcomes.csv", "/api/research/studies/s1/export.csv", "/api/staff/reports/export", "/api/staff/yellowbook/e1/export.pdf"];

  it("answers 503 for research and export routes when the secret is missing", async () => {
    for (const path of gated) {
      const response = await get(path);
      expect(response.status, path).toBe(503);
      expect(response.body.code, path).toBe("research_secret_missing");
    }
  });

  it("treats a secret shorter than 32 bytes as missing", async () => {
    process.env.RESEARCH_PSEUDONYM_SECRET = "a".repeat(31);
    expect((await get("/api/research/studies")).body.code).toBe("research_secret_missing");
  });

  it("lets research routes through to the normal checks once the secret is set", async () => {
    process.env.RESEARCH_PSEUDONYM_SECRET = "a".repeat(32);
    const response = await get("/api/research/studies");
    expect(response.status).toBe(503);
    expect(response.body.code).toBe("db_unconfigured");
  });

  it("does not affect non-research routes", async () => {
    expect((await get("/api/providers")).status).toBe(200);
  });
});

describe("start-up robustness", () => {
  const TEMPLATE = "mysql://<user>:<password>@<host>:3306/<database>";

  it("finishes module start-up (the serverless adapter refuses a half-started module)", () => {
    expect(isServerModuleReady()).toBe(true);
  });

  it("treats a template DATABASE_URL as unset: health 200 db:unconfigured, DB routes 503 JSON", async () => {
    process.env.DATABASE_URL = TEMPLATE;
    const health = await get("/api/health");
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({ ok: true, db: "unconfigured" });
    const cases = await get("/api/cases/mine");
    expect(cases.status).toBe(503);
    expect(cases.body.code).toBe("db_unconfigured");
  });

  it("falls back to DB_* when DATABASE_URL is a template", async () => {
    Object.assign(process.env, { DATABASE_URL: TEMPLATE, DB_HOST: "127.0.0.1", DB_PORT: "1", DB_USER: "u", DB_PASSWORD: "p", DB_NAME: "n" });
    const health = await get("/api/health");
    expect(health.status).toBe(200);
    expect(health.body.db).toBe("error");
    const setup = await get("/api/setup/status");
    expect(setup.status).toBe(503);
    expect(setup.body.code).toBe("db_unavailable");
  });

  it("ignores placeholder LEGACY_ and COCKROACH_DATABASE_URL: health stays 200 JSON and other routes answer JSON, never 500", async () => {
    // mysql2 used to throw "Invalid URL" synchronously for this pool URI, which crashed start-up in production.
    Object.assign(process.env, { LEGACY_DATABASE_URL: TEMPLATE, COCKROACH_DATABASE_URL: "postgresql://<user>:<password>@<host>:26257/<db>" });
    const health = await get("/api/health");
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({ ok: true, db: "unconfigured", databaseMode: "legacy" });
    for (const path of ["/api/admin/database-health", "/api/cases/mine", "/api/referrals/status/CASE-2026-ABCDEF"]) {
      const response = await fetch(`${baseUrl}${path}`);
      expect(response.status, path).toBeGreaterThanOrEqual(401);
      expect(response.status, path).not.toBe(500);
      expect(response.headers.get("content-type"), path).toMatch(/application\/json/);
      expect(await response.text(), path).not.toMatch(/reading 'has'/);
    }
    expect((await fetch(`${baseUrl}/api/providers`)).status).toBe(200);
  });

  it("falls back to the primary DB_* pool when LEGACY_DATABASE_URL is a placeholder", async () => {
    Object.assign(process.env, { LEGACY_DATABASE_URL: TEMPLATE, DB_HOST: "127.0.0.1", DB_PORT: "1", DB_USER: "u", DB_PASSWORD: "p", DB_NAME: "n" });
    const health = await get("/api/health");
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({ db: "error", databaseMode: "legacy" });
    const setup = await get("/api/setup/status");
    expect(setup.status).toBe(503);
    expect(setup.body.code).toBe("db_unavailable");
  });
});
