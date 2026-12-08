import { afterEach, describe, expect, it, vi } from "vitest";
import { DualDatabaseAdapter, normalizeRows, toPostgresPlaceholders } from "./dualDatabase";

describe("dual database utilities", () => {
  it("converts unquoted MySQL placeholders without touching quoted question marks", () => {
    expect(toPostgresPlaceholders("SELECT * FROM t WHERE id = ? AND note = '?' AND status = ?")).toBe("SELECT * FROM t WHERE id = $1 AND note = '?' AND status = $2");
  });

  it("normalizes dates, buffers, object keys, and row ordering for parity comparison", () => {
    expect(normalizeRows([{ z: 1, a: new Date("2026-01-01T00:00:00.000Z") }, { a: 2, z: Buffer.from("x") }])).toEqual([
      [{ a: "2026-01-01T00:00:00.000Z", z: 1 }][0],
      [{ a: 2, z: "eA==" }][0],
    ]);
  });

  it("does not require credentials to expose an explicit unconfigured runtime", () => {
    const adapter = new DualDatabaseAdapter({ mode: "shadow", cockroachUrl: "", legacyUrl: "" });
    expect(adapter.snapshot()).toMatchObject({ mode: "shadow", configured: { cockroach: false, legacy: false }, totals: { shadowQueries: 0, matches: 0, mismatches: 0, errors: 0 } });
  });

});

describe("DualDatabaseAdapter with placeholder URLs", () => {
  const TEMPLATE = "mysql://<user>:<password>@<host>:3306/<database>";
  const VARS = ["LEGACY_DATABASE_URL", "COCKROACH_DATABASE_URL", "DATABASE_URL", "DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME", "DB_PORT", "DB_MODE"] as const;
  const saved: Record<string, string | undefined> = {};
  for (const name of VARS) saved[name] = process.env[name];
  afterEach(() => {
    for (const name of VARS) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
    vi.restoreAllMocks();
  });

  function setEnv(values: Partial<Record<(typeof VARS)[number], string>>) {
    for (const name of VARS) delete process.env[name];
    Object.assign(process.env, values);
  }

  it("does not throw on placeholder LEGACY_ and COCKROACH_DATABASE_URL, warns, and falls back to the primary DB_* pool", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    setEnv({ LEGACY_DATABASE_URL: TEMPLATE, COCKROACH_DATABASE_URL: "postgresql://<user>:<password>@<host>:26257/<db>", DB_HOST: "db.example.com", DB_USER: "u", DB_PASSWORD: "p", DB_NAME: "n" });
    let adapter: DualDatabaseAdapter | undefined;
    expect(() => { adapter = new DualDatabaseAdapter(); }).not.toThrow();
    expect(adapter!.snapshot().configured).toEqual({ cockroach: false, legacy: true });
    const messages = warn.mock.calls.map((call) => String(call[0])).join("\n");
    expect(messages).toMatch(/LEGACY_DATABASE_URL/);
    expect(messages).toMatch(/COCKROACH_DATABASE_URL/);
    expect(messages).not.toContain("<password>");
  });

  it("treats an unparseable legacy URL as unset, and reports no legacy target when nothing else is configured", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    setEnv({ LEGACY_DATABASE_URL: "not a url" });
    const adapter = new DualDatabaseAdapter();
    expect(adapter.snapshot().configured).toEqual({ cockroach: false, legacy: false });
  });

  it("still uses a valid LEGACY_DATABASE_URL for its own pool", () => {
    setEnv({ LEGACY_DATABASE_URL: "mysql://u:p@legacy.example.com:3306/app" });
    expect(new DualDatabaseAdapter().snapshot().configured.legacy).toBe(true);
  });
});
