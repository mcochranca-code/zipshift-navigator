import { describe, expect, it } from "vitest";
import { planStatement, runMigrations, type MigrationConnection } from "./migrate";

describe("portable DROP COLUMN (MySQL 8 / TiDB have no DROP COLUMN IF EXISTS)", () => {
  it("plans a guarded drop_column step and strips IF EXISTS", () => {
    expect(planStatement("ALTER TABLE t DROP COLUMN IF EXISTS old_col")).toEqual([{ kind: "drop_column", table: "t", column: "old_col", sql: "ALTER TABLE `t` DROP COLUMN `old_col`" }]);
    expect(planStatement("ALTER TABLE t DROP old_col")[0]).toMatchObject({ kind: "drop_column", column: "old_col" });
    expect(planStatement("ALTER TABLE t DROP INDEX idx_a")[0].kind).toBe("sql");
    expect(planStatement("ALTER TABLE t DROP PRIMARY KEY")[0].kind).toBe("sql");
    expect(planStatement("ALTER TABLE t DROP FOREIGN KEY fk_a")[0].kind).toBe("sql");
  });

  it("drops a column that exists and skips one that is already gone", async () => {
    const calls: string[] = [];
    const present = new Set(["keep_me"]);
    const connection: MigrationConnection = {
      async query(sql: string, params: unknown[] = []) {
        calls.push(sql);
        if (sql.startsWith("SELECT GET_LOCK")) return [[{ acquired: 1 }], []];
        if (sql.startsWith("SELECT name FROM schema_migrations")) return [[], []];
        if (sql.includes("information_schema.COLUMNS")) return [present.has(String(params[1])) ? [{ present: 1 }] : [], []];
        return [[], []];
      },
    };
    await runMigrations(connection, [{ name: "20990101_drop.sql", sql: "ALTER TABLE t DROP COLUMN keep_me;\nALTER TABLE t DROP COLUMN already_gone;", checksum: "x" }]);
    expect(calls).toContain("ALTER TABLE `t` DROP COLUMN `keep_me`");
    expect(calls).not.toContain("ALTER TABLE `t` DROP COLUMN `already_gone`");
  });
});
