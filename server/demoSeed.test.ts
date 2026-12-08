import { describe, expect, it } from "vitest";
import { DEMO_RESOURCES, DEMO_SEED_SOURCE, applyDemoSeed, isDemoSeedEnabled } from "./demoSeed";

describe("demo seed", () => {
  it("is enabled only by DEMO_SEED=1", () => {
    expect(isDemoSeedEnabled({ DEMO_SEED: "1" })).toBe(true);
    for (const value of [undefined, "", "0", "true", "yes"]) expect(isDemoSeedEnabled({ DEMO_SEED: value })).toBe(false);
  });

  it("contains only clearly fictional resources", () => {
    expect(DEMO_RESOURCES.length).toBeGreaterThan(0);
    for (const resource of DEMO_RESOURCES) {
      expect(resource.name).toMatch(/^DEMO /);
      expect(resource.phone).toMatch(/555-01\d\d/);
      expect(resource.address).toMatch(/demo address/);
      expect(resource.sourceId).toMatch(/^demo-/);
    }
  });

  it("inserts demo rows when enabled and removes them when disabled", async () => {
    const statements: Array<{ sql: string; params: unknown[] }> = [];
    const db = { execute: async (sql: string, params: Array<string | number | boolean | null>) => { statements.push({ sql, params }); return [] as unknown; } };
    expect(await applyDemoSeed(db, { enabled: true, newId: () => "id" })).toEqual({ seeded: DEMO_RESOURCES.length });
    expect(statements.every((statement) => /^INSERT IGNORE/.test(statement.sql.trim()))).toBe(true);
    expect(statements.some((statement) => /client|referral_cases|app_users/.test(statement.sql))).toBe(false);
    statements.length = 0;
    expect(await applyDemoSeed(db, { enabled: false, newId: () => "id" })).toEqual({ seeded: 0 });
    expect(statements.map((statement) => statement.sql)).toEqual(["DELETE FROM directory_resources WHERE source = ?", "DELETE FROM provider_operating_requirements WHERE source_document = ?"]);
    expect(statements[0].params).toEqual([DEMO_SEED_SOURCE]);
  });
});
