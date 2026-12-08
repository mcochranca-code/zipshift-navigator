import { createServer, type Server } from "node:http";
import express from "express";
import { afterEach, describe, expect, it } from "vitest";
import { createVercelHandler, normalizeVercelApiUrl } from "./vercel";

describe("normalizeVercelApiUrl", () => {
  it("maps the vercel.json rewrite back onto the API path", () => {
    expect(normalizeVercelApiUrl("/api?__path=health")).toBe("/api/health");
    expect(normalizeVercelApiUrl("/api?__path=cases/abc/events&limit=5")).toBe("/api/cases/abc/events?limit=5");
    expect(normalizeVercelApiUrl("/api?__path=research/access-outcomes.csv&path=research/access-outcomes.csv")).toBe("/api/research/access-outcomes.csv");
    expect(normalizeVercelApiUrl("/api?__path=")).toBe("/api");
  });

  it("leaves original URLs untouched", () => {
    expect(normalizeVercelApiUrl("/api/health")).toBe("/api/health");
    expect(normalizeVercelApiUrl("/api/directory?search=food")).toBe("/api/directory?search=food");
  });

  it("re-encodes each path segment", () => {
    expect(normalizeVercelApiUrl("/api?__path=saved-resources/PV%200001")).toBe("/api/saved-resources/PV%200001");
    expect(normalizeVercelApiUrl("/api?__path=saved-resources//x/")).toBe("/api/saved-resources/x");
  });
});

describe("createVercelHandler", () => {
  let server: Server | undefined;
  afterEach(() => new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve())));

  async function serve(handler: ReturnType<typeof createVercelHandler>) {
    server = createServer((req, res) => void handler(req, res));
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    return `http://127.0.0.1:${address.port}`;
  }

  it("serves Express routes through the rewrite and 404s unknown paths as JSON", async () => {
    let builds = 0;
    const handler = createVercelHandler(async () => {
      builds += 1;
      const app = express();
      app.get("/api/health", (_req, res) => res.json({ ok: true, db: "unconfigured" }));
      return app;
    });
    const base = await serve(handler);
    const health = await fetch(`${base}/api?__path=health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true, db: "unconfigured" });
    const missing = await fetch(`${base}/api?__path=missing`);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "API route not found." });
    expect(builds).toBe(1);
  });

  it("answers 503 JSON when the app fails to start, and retries on the next request", async () => {
    let attempts = 0;
    const handler = createVercelHandler(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("boom");
      const app = express();
      app.get("/api/health", (_req, res) => res.json({ ok: true }));
      return app;
    });
    const base = await serve(handler);
    const first = await fetch(`${base}/api/health`);
    expect(first.status).toBe(503);
    expect(await first.json()).toMatchObject({ code: "api_unavailable" });
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
  });
});
