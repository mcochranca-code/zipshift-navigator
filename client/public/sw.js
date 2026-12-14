/* ZipShift Navigator service worker (brief (c)9: offline-first; C5, C7/I5).
 *
 * - Precaches the app shell. The resource directory ships inside the app bundle
 *   with its "data as of" date, so precaching the bundle precaches the directory.
 * - /api: network-first, falling back to cache, but ONLY for public reference data
 *   (the listings, county and emergency lists, covered ZIPs, display settings).
 * - Never caches /api/auth, /api/cases, research, or any personal endpoint, and
 *   never caches a non-GET request. Everything not on the allowlist goes straight
 *   to the network.
 *
 * At build time scripts/swPrecachePlugin.ts replaces the version and the precache list.
 */
/* eslint-disable no-restricted-globals */
const SW_VERSION = "__ZS_SW_VERSION__";
const SHELL_CACHE = `zipshift-shell-${SW_VERSION}`;
const DATA_CACHE = "zipshift-public-data-v1";
const PRECACHE_URLS = /*__ZS_PRECACHE__*/ ["/", "/index.html", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png"];

/** Public, non-personal reference data that may be kept for offline use. */
const PUBLIC_API_PATHS = ["/api/providers", "/api/county-resources", "/api/directory/listings", "/api/emergency-resources", "/api/coverage/zips", "/api/global-settings"];

/** Personal or staff endpoints: never cached, whatever else changes. */
const PERSONAL_API_PREFIXES = [
  "/api/auth", "/api/cases", "/api/research", "/api/profile", "/api/saved-resources", "/api/referrals",
  "/api/intake", "/api/feedback", "/api/notifications", "/api/staff", "/api/admin", "/api/care-portal",
  "/api/analytics", "/api/events", "/api/setup", "/api/intake-library", "/api/health",
];

function matchesPrefix(path, prefix) {
  return path === prefix || path.startsWith(prefix + "/") || path.startsWith(prefix + ".") || path.startsWith(prefix + "?");
}

/**
 * Which strategy a request gets. Pure, so tests can check the rules directly.
 * @returns {"network-only" | "network-first" | "navigation" | "cache-first"}
 */
function cacheStrategy(rawUrl, method, mode, origin) {
  if ((method || "GET").toUpperCase() !== "GET") return "network-only";
  let url;
  try { url = new URL(rawUrl, origin || "https://zipshift.invalid"); } catch { return "network-only"; }
  if (origin && url.origin !== origin) return "network-only";
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (path === "/api" || path.startsWith("/api/")) {
    if (PERSONAL_API_PREFIXES.some((prefix) => matchesPrefix(path, prefix))) return "network-only";
    if (PUBLIC_API_PATHS.includes(path)) return "network-first";
    return "network-only";
  }
  if (path === "/sw.js") return "network-only";
  if (mode === "navigate") return "navigation";
  if (path.startsWith("/assets/") || path.startsWith("/icons/") || path.startsWith("/brand/") || path === "/manifest.webmanifest") return "cache-first";
  return "network-only";
}

const policy = { cacheStrategy, PUBLIC_API_PATHS, PERSONAL_API_PREFIXES, PRECACHE_URLS, SHELL_CACHE, DATA_CACHE };
self.zipshiftCachePolicy = policy;

async function precache() {
  const cache = await caches.open(SHELL_CACHE);
  await Promise.all(PRECACHE_URLS.map((url) => cache.add(new Request(url, { cache: "reload" })).catch(() => undefined)));
}

async function cleanOldCaches() {
  const keys = await caches.keys();
  await Promise.all(keys.filter((key) => key.startsWith("zipshift-shell-") && key !== SHELL_CACHE).map((key) => caches.delete(key)));
}

async function networkFirst(request) {
  const cache = await caches.open(DATA_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === "basic") await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw error;
  }
}

async function navigation(request) {
  try {
    return await fetch(request);
  } catch {
    const cache = await caches.open(SHELL_CACHE);
    return (await cache.match("/index.html")) || (await cache.match("/")) || Response.error();
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok && response.type === "basic") await cache.put(request, response.clone());
  return response;
}

if (typeof self.addEventListener === "function") {
  self.addEventListener("install", (event) => {
    event.waitUntil(precache().then(() => self.skipWaiting && self.skipWaiting()));
  });

  self.addEventListener("activate", (event) => {
    event.waitUntil(cleanOldCaches().then(() => self.clients && self.clients.claim()));
  });

  self.addEventListener("fetch", (event) => {
    const request = event.request;
    const origin = self.location && self.location.origin;
    const strategy = cacheStrategy(request.url, request.method, request.mode, origin);
    if (strategy === "network-only") return; // the browser handles it; nothing is cached
    if (strategy === "network-first") event.respondWith(networkFirst(request));
    else if (strategy === "navigation") event.respondWith(navigation(request));
    else if (strategy === "cache-first") event.respondWith(cacheFirst(request));
  });

  self.addEventListener("message", (event) => {
    if (event.data === "zipshift:clear-data-cache") event.waitUntil(caches.delete(DATA_CACHE));
  });
}
