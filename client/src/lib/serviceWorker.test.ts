import { readFileSync, mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { finalizeServiceWorker } from "../../../scripts/swPrecachePlugin";

// Brief (c)9: the service worker's cache rules. Personal endpoints are never cached.
const SW_PATH = path.resolve(__dirname, "../../public/sw.js");

type Policy = { cacheStrategy: (url: string, method?: string, mode?: string, origin?: string) => string; PUBLIC_API_PATHS: string[]; PERSONAL_API_PREFIXES: string[]; PRECACHE_URLS: string[] };

function loadPolicy(source = readFileSync(SW_PATH, "utf8")): Policy {
  const self: Record<string, unknown> = {};
  vm.runInNewContext(source, { self, URL, console });
  return self.zipshiftCachePolicy as Policy;
}

const ORIGIN = "https://zipshift.example";

describe("service worker cache rules", () => {
  const policy = loadPolicy();
  const strategy = (pathname: string, method = "GET", mode = "cors") => policy.cacheStrategy(`${ORIGIN}${pathname}`, method, mode, ORIGIN);

  it("never caches auth, cases, research, referrals, or any other personal endpoint", () => {
    const personal = ["/api/auth/me", "/api/auth/login", "/api/cases/mine", "/api/cases/abc/events", "/api/research/studies", "/api/research/access-outcomes.csv", "/api/profile", "/api/profile/consents", "/api/saved-resources", "/api/saved-resources/PV-0001", "/api/referrals/status/CASE-2026-1A2B3C", "/api/intake", "/api/feedback", "/api/notifications", "/api/staff/cases", "/api/admin/users", "/api/care-portal/queue", "/api/health"];
    for (const pathname of personal) expect(strategy(pathname), pathname).toBe("network-only");
    // Unknown API routes default to the network too.
    expect(strategy("/api/something-new")).toBe("network-only");
    expect(strategy("/api")).toBe("network-only");
  });

  it("uses network-first (cache fallback) only for public reference data", () => {
    for (const pathname of ["/api/providers", "/api/county-resources", "/api/emergency-resources", "/api/coverage/zips", "/api/global-settings"]) {
      expect(strategy(pathname), pathname).toBe("network-first");
    }
    expect(policy.PUBLIC_API_PATHS.some((p) => policy.PERSONAL_API_PREFIXES.some((prefix) => p.startsWith(prefix)))).toBe(false);
  });

  it("never caches writes or other origins", () => {
    expect(strategy("/api/providers", "POST")).toBe("network-only");
    expect(strategy("/api/feedback", "POST")).toBe("network-only");
    expect(policy.cacheStrategy("https://nominatim.openstreetmap.org/search?q=95354", "GET", "cors", ORIGIN)).toBe("network-only");
  });

  it("serves the app shell offline and caches hashed assets", () => {
    expect(strategy("/", "GET", "navigate")).toBe("navigation");
    expect(strategy("/search", "GET", "navigate")).toBe("navigation");
    expect(strategy("/assets/index-abc123.js")).toBe("cache-first");
    expect(strategy("/icons/icon-192.png")).toBe("cache-first");
    expect(strategy("/sw.js")).toBe("network-only");
    expect(policy.PRECACHE_URLS).toContain("/index.html");
  });

  it("build step fills in the precache list (app shell with the bundled directory) and a version", () => {
    const outDir = mkdtempSync(path.join(tmpdir(), "zs-sw-"));
    mkdirSync(path.join(outDir, "assets"));
    mkdirSync(path.join(outDir, "__manus__"));
    writeFileSync(path.join(outDir, "index.html"), "<html></html>");
    writeFileSync(path.join(outDir, "assets", "index-abc123.js"), "/* includes providers.json */");
    writeFileSync(path.join(outDir, "assets", "promo.mp4"), "video");
    writeFileSync(path.join(outDir, "__manus__", "debug-collector.js"), "debug");
    writeFileSync(path.join(outDir, "sw.js"), readFileSync(SW_PATH, "utf8"));
    const result = finalizeServiceWorker(outDir)!;
    expect(result.urls).toEqual(["/", "/assets/index-abc123.js", "/index.html"]);
    const built = readFileSync(path.join(outDir, "sw.js"), "utf8");
    expect(built).not.toContain("__ZS_SW_VERSION__");
    const builtPolicy = loadPolicy(built);
    expect(builtPolicy.PRECACHE_URLS).toEqual(result.urls);
    expect(builtPolicy.cacheStrategy(`${ORIGIN}/api/auth/me`, "GET", "cors", ORIGIN)).toBe("network-only");
  });

  it("ships a web app manifest linked from index.html", () => {
    const manifest = JSON.parse(readFileSync(path.resolve(__dirname, "../../public/manifest.webmanifest"), "utf8")) as { icons: Array<{ sizes: string }>; display: string; start_url: string };
    expect(manifest.display).toBe("standalone");
    expect(manifest.icons.map((icon) => icon.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    expect(readFileSync(path.resolve(__dirname, "../../index.html"), "utf8")).toContain('rel="manifest"');
  });
});
