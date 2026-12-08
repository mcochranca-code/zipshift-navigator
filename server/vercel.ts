import type { IncomingMessage, ServerResponse } from "node:http";
import type { Express } from "express";

/**
 * Vercel Function adapter for the ZipShift Express API.
 *
 * vercel.json rewrites /api/<rest> to /api?__path=<rest>, which lands on api/index.
 * Vercel may hand the function either the original URL (/api/cases/mine?x=1) or the rewrite
 * destination (/api?__path=cases/mine&x=1); both map back onto the Express routes.
 *
 * The Express app is built once per cold start. It opens no database connection until a
 * request needs one; that request runs pending migrations under GET_LOCK first.
 */
export const VERCEL_PATH_PARAM = "__path";
const API_MOUNT = "/api";

export function normalizeVercelApiUrl(url: string | undefined) {
  if (typeof url !== "string") return url;
  const parsed = new URL(url, "http://localhost");
  const rewrittenPath = parsed.searchParams.get(VERCEL_PATH_PARAM);
  parsed.searchParams.delete(VERCEL_PATH_PARAM);
  // Vercel also appends the source's named segment (`path=<rest>`) to the rewrite; drop that copy.
  if (rewrittenPath !== null && parsed.searchParams.get("path") === rewrittenPath) parsed.searchParams.delete("path");
  let pathname = parsed.pathname;
  if (rewrittenPath !== null && (pathname === API_MOUNT || pathname === `${API_MOUNT}/` || pathname === "/api/index")) {
    const segments = rewrittenPath.split("/").filter((segment) => segment !== "").map((segment) => {
      let decoded = segment;
      try {
        decoded = decodeURIComponent(segment);
      } catch {
        // keep the raw segment
      }
      return encodeURIComponent(decoded);
    });
    pathname = segments.length ? `${API_MOUNT}/${segments.join("/")}` : API_MOUNT;
  }
  const search = parsed.searchParams.toString();
  return `${pathname}${search ? `?${search}` : ""}`;
}

type AppFactory = () => Promise<Express>;

async function defaultAppFactory() {
  // Tell the module not to open a port, then load it lazily (after the flag is set).
  process.env.ZIPSHIFT_SERVERLESS ??= "1";
  const { createZipShiftApp } = await import("./index");
  return createZipShiftApp({ serveStatic: false });
}

/** Builds a Vercel (req, res) handler around the Express app. */
export function createVercelHandler(factory: AppFactory = defaultAppFactory) {
  let appPromise: Promise<Express> | undefined;
  const getApp = () => {
    appPromise ??= factory().catch((error) => {
      appPromise = undefined;
      throw error;
    });
    return appPromise;
  };

  return async function handler(req: IncomingMessage, res: ServerResponse) {
    req.url = normalizeVercelApiUrl(req.url);
    let app: Express;
    try {
      app = await getApp();
    } catch (error) {
      console.error("ZipShift API failed to start", error);
      res.statusCode = 503;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "The API is temporarily unavailable.", code: "api_unavailable" }));
      return;
    }
    await new Promise<void>((resolve) => {
      res.once("finish", resolve);
      res.once("close", resolve);
      app(req as never, res as never, () => {
        if (!res.headersSent) {
          res.statusCode = 404;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
        }
        if (!res.writableEnded) res.end(JSON.stringify({ error: "API route not found." }));
        resolve();
      });
    });
  };
}

export default createVercelHandler();
