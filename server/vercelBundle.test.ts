import { createServer, type Server } from "node:http";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Regression for production: LEGACY_DATABASE_URL (and DATABASE_URL / COCKROACH_DATABASE_URL) held the
 * template "mysql://<user>:<password>@<host>:3306/<database>". mysql2's createPool({ uri }) threw
 * "Invalid URL" while the dual-database adapter was built during module start-up; in the esbuild
 * bundle that Vercel runs, the aborted start-up left module-level values unassigned, so /api/health answered 500 and other
 * routes failed with "Cannot read properties of undefined (reading 'has')". This builds the real
 * bundle (same flags as `pnpm build:api`) and checks health stays 200 and other routes answer 503 JSON.
 */
const TEMPLATE = "mysql://<user>:<password>@<host>:3306/<database>";
const ENV = ["DATABASE_URL", "LEGACY_DATABASE_URL", "COCKROACH_DATABASE_URL", "VERCEL", "ZIPSHIFT_SERVERLESS", "DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME", "DB_PORT"] as const;
const saved: Record<string, string | undefined> = {};
let server: Server;
let base = "";

beforeAll(async () => {
  for (const name of ENV) saved[name] = process.env[name];
  for (const name of ENV) delete process.env[name];
  Object.assign(process.env, { DATABASE_URL: TEMPLATE, LEGACY_DATABASE_URL: TEMPLATE, COCKROACH_DATABASE_URL: "postgresql://<user>:<password>@<host>:26257/<db>", VERCEL: "1", ZIPSHIFT_SERVERLESS: "1" });
  const outDir = path.resolve("node_modules/.cache/zipshift-bundle-test");
  mkdirSync(outDir, { recursive: true });
  const outfile = path.join(outDir, `zipshift-api-${process.pid}.mjs`);
  await build({ entryPoints: ["server/vercel.ts"], platform: "node", target: "node22", packages: "external", bundle: true, format: "esm", outfile, logLevel: "silent" });
  const bundle = await import(pathToFileURL(outfile).href) as { default: (req: unknown, res: unknown) => Promise<void> };
  server = createServer((req, res) => void bundle.default(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  base = `http://127.0.0.1:${address.port}`;
}, 60_000);

afterAll(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  for (const name of ENV) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

describe("bundled Vercel function with a template DATABASE_URL", () => {
  it("answers /api/health with 200 JSON on every request", async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await fetch(`${base}/api?__path=health`);
      expect(response.status).toBe(200);
      const body = await response.json() as Record<string, unknown>;
      expect(body).toMatchObject({ ok: true, db: "unconfigured", databaseMode: "legacy" });
    }
  });

  it("answers other routes with JSON (503 for database routes), never the 'has' TypeError", async () => {
    for (const route of ["cases/mine", "setup/status", "referrals/status/CASE-2026-ABCDEF"]) {
      const response = await fetch(`${base}/api?__path=${route}`);
      expect(response.status, route).toBe(503);
      expect(response.headers.get("content-type"), route).toMatch(/application\/json/);
      expect(await response.text(), route).not.toMatch(/reading 'has'/);
    }
    expect((await fetch(`${base}/api?__path=providers`)).status).toBe(200);
  });
});
