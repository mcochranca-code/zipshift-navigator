import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The retired HSAI score (brief (e)2) must not reach any client-facing API response.
 * Staff YellowBook encounter records keep their stored field (later provider-side phase).
 */
const source = readFileSync(new URL("./index.ts", import.meta.url), "utf8");

function routeBody(path: string) {
  const start = source.indexOf(`app.get("${path}"`);
  expect(start, path).toBeGreaterThan(-1);
  const next = source.indexOf("\n  app.", start + 10);
  return source.slice(start, next);
}

describe("client-facing APIs", () => {
  it("never send hsaiScore", () => {
    for (const path of ["/api/resources/canonical", "/api/directory", "/api/providers", "/api/county-resources", "/api/emergency-resources", "/api/referrals/status/:code"]) {
      expect(routeBody(path), path).not.toMatch(/hsaiScore|hsai_score/);
    }
  });

  it("hide sensitive-location listings from public endpoints", () => {
    expect(routeBody("/api/providers")).toMatch(/publicProviders/);
    expect(source).toMatch(/const publicProviders = withoutSensitiveLocations\(/);
    expect(routeBody("/api/county-resources")).toMatch(/withoutSensitiveLocations/);
    expect(routeBody("/api/emergency-resources")).toMatch(/withoutSensitiveLocations/);
    expect(routeBody("/api/directory")).toMatch(/isSensitiveLocation/);
    expect(routeBody("/api/resources/canonical")).toMatch(/withoutSensitiveLocations|isSensitiveLocation/);
  });
});
