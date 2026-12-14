import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

/**
 * Fills in the service worker's precache list and version after `vite build`
 * (brief (c)9). The list is the built app shell: index.html, the hashed JS/CSS
 * bundles (which include the resource directory and its "data as of" date),
 * the manifest, and icons. Large media and debug files are left out.
 */
const MAX_PRECACHE_BYTES = 3 * 1024 * 1024;
const SKIP = [/^sw\.js$/, /^__manus__\//, /^forms\//, /\.(mp4|webm|map)$/i, /^\.gitkeep$/];

function walk(root: string, dir = root): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return walk(root, full);
    return [path.relative(root, full).split(path.sep).join("/")];
  });
}

export function precacheList(outDir: string) {
  return walk(outDir)
    .filter((file) => !SKIP.some((pattern) => pattern.test(file)))
    .filter((file) => statSync(path.join(outDir, file)).size <= MAX_PRECACHE_BYTES)
    .sort()
    .map((file) => `/${file}`)
    .concat("/")
    .sort();
}

export function finalizeServiceWorker(outDir: string) {
  const swPath = path.join(outDir, "sw.js");
  if (!existsSync(swPath)) return null;
  const urls = precacheList(outDir);
  const hash = createHash("sha256");
  for (const url of urls) if (url !== "/") hash.update(url).update(readFileSync(path.join(outDir, url.slice(1))));
  const version = hash.digest("hex").slice(0, 12);
  const source = readFileSync(swPath, "utf8")
    .replace("\"__ZS_SW_VERSION__\"", JSON.stringify(version))
    .replace(/\/\*__ZS_PRECACHE__\*\/\s*\[[^\]]*\]/, JSON.stringify(urls));
  writeFileSync(swPath, source);
  return { version, urls };
}

export function serviceWorkerPrecachePlugin(): Plugin {
  let outDir = "";
  return {
    name: "zipshift-sw-precache",
    apply: "build",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const result = finalizeServiceWorker(outDir);
      if (result) this.info?.(`service worker ${result.version}: ${result.urls.length} files precached`);
    },
  };
}
