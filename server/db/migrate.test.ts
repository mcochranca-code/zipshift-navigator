import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MIGRATION_LOCK_NAME, loadMigrationFiles, orderMigrationNames, planMigration, planStatement, runMigrations, splitSqlStatements, type MigrationConnection } from "./migrate";

const MIGRATIONS_DIR = path.resolve(__dirname, "../migrations");

describe("migration planning", () => {
  it("splits statements and drops comments", () => {
    expect(splitSqlStatements("-- note; with semicolon\nCREATE TABLE a (x INT);\n/* block; */ INSERT INTO a VALUES ('a;b');")).toEqual(["CREATE TABLE a (x INT)", "INSERT INTO a VALUES ('a;b')"]);
  });

  it("rewrites MariaDB-only IF NOT EXISTS clauses into guarded portable steps", () => {
    expect(planStatement("ALTER TABLE yellowbook_encounters\n  ADD COLUMN IF NOT EXISTS updated_by_role VARCHAR(32) NULL AFTER updated_at")).toEqual([
      { kind: "column", table: "yellowbook_encounters", column: "updated_by_role", sql: "ALTER TABLE `yellowbook_encounters` ADD COLUMN `updated_by_role` VARCHAR(32) NULL AFTER updated_at" },
    ]);
    expect(planStatement("ALTER TABLE care_document_signatures ADD UNIQUE INDEX IF NOT EXISTS uq_x (document_id, signer_role)")).toEqual([
      { kind: "index", table: "care_document_signatures", index: "uq_x", sql: "ALTER TABLE `care_document_signatures` ADD UNIQUE INDEX `uq_x` (document_id, signer_role)" },
    ]);
    expect(planStatement("ALTER TABLE referral_cases ADD CONSTRAINT fk_a FOREIGN KEY (study_id) REFERENCES studies(id) ON DELETE SET NULL")[0]).toMatchObject({ kind: "constraint", constraint: "fk_a" });
  });

  it("splits multi-clause ALTERs without breaking parenthesized lists", () => {
    const steps = planStatement("ALTER TABLE t ADD COLUMN IF NOT EXISTS a CHAR(64) NULL, ADD COLUMN b DECIMAL(10,2) NULL, ADD INDEX idx_ab (a, b)");
    expect(steps.map((step) => step.kind)).toEqual(["column", "column", "index"]);
    expect(steps[1].sql).toBe("ALTER TABLE `t` ADD COLUMN `b` DECIMAL(10,2) NULL");
  });

  it("produces no MariaDB-only syntax for any shipped migration (MySQL 8 / TiDB compatible)", () => {
    for (const file of loadMigrationFiles(MIGRATIONS_DIR)) {
      for (const step of planMigration(file.sql)) {
        if (/^ALTER\s+TABLE/i.test(step.sql)) expect(step.sql, `${file.name}: ${step.sql}`).not.toMatch(/IF\s+NOT\s+EXISTS/i);
        expect(step.sql, file.name).not.toMatch(/\bENGINE\s*=|\bCREATE\s+OR\s+REPLACE\b|\bRETURNING\b/i);
      }
    }
  });

  it("includes the base schema and the access-outcomes migration, base schema first", () => {
    const names = loadMigrationFiles(MIGRATIONS_DIR).map((file) => file.name);
    expect(names.length).toBe(readdirSync(MIGRATIONS_DIR).filter((name) => name.endsWith(".sql")).length);
    expect(names[0]).toBe("20260801_base_schema.sql");
    expect(names).toContain("20261106_add_access_outcomes_and_housing_status.sql");
  });

  it("runs case_tasks after case_milestones, which its foreign key references", () => {
    const ordered = orderMigrationNames(["20261006_add_longitudinal_milestone_permissions.sql", "20261009_x.sql", "20261006_add_case_tasks_milestone_links.sql"]);
    expect(ordered).toEqual(["20261006_add_longitudinal_milestone_permissions.sql", "20261006_add_case_tasks_milestone_links.sql", "20261009_x.sql"]);
  });
});

function fakeConnection({ lock = 1, applied = [] as string[], existingColumns = [] as string[] } = {}) {
  const calls: string[] = [];
  const connection: MigrationConnection = {
    async query(sql: string, params: unknown[] = []) {
      calls.push(sql);
      if (sql.startsWith("SELECT GET_LOCK")) return [[{ acquired: lock }], []];
      if (sql.startsWith("SELECT name FROM schema_migrations")) return [applied.map((name) => ({ name })), []];
      if (sql.includes("information_schema.COLUMNS")) return [existingColumns.includes(String(params[1])) ? [{ present: 1 }] : [], []];
      if (sql.includes("information_schema")) return [[], []];
      return [[], []];
    },
  };
  return { connection, calls };
}

describe("runMigrations", () => {
  const files = [
    { name: "001_a.sql", sql: "CREATE TABLE IF NOT EXISTS a (id INT PRIMARY KEY);", checksum: "x" },
    { name: "002_b.sql", sql: "ALTER TABLE a ADD COLUMN IF NOT EXISTS b INT NULL, ADD COLUMN IF NOT EXISTS c INT NULL;", checksum: "y" },
  ];

  it("applies pending files under GET_LOCK, records them, and releases the lock", async () => {
    const { connection, calls } = fakeConnection({ existingColumns: ["b"] });
    const result = await runMigrations(connection, files, { log: () => undefined });
    expect(result).toEqual({ applied: ["001_a.sql", "002_b.sql"], skipped: [] });
    expect(calls[0]).toMatch(/GET_LOCK/);
    expect(calls.some((sql) => sql === "ALTER TABLE `a` ADD COLUMN `c` INT NULL")).toBe(true);
    expect(calls.some((sql) => sql.includes("ADD COLUMN `b`"))).toBe(false);
    expect(calls.filter((sql) => sql.startsWith("INSERT INTO schema_migrations"))).toHaveLength(2);
    expect(calls.at(-1)).toMatch(/RELEASE_LOCK/);
  });

  it("skips files already recorded in schema_migrations", async () => {
    const { connection, calls } = fakeConnection({ applied: ["001_a.sql", "002_b.sql"] });
    expect(await runMigrations(connection, files, { log: () => undefined })).toEqual({ applied: [], skipped: ["001_a.sql", "002_b.sql"] });
    expect(calls.some((sql) => sql.startsWith("ALTER") || sql.startsWith("CREATE TABLE IF NOT EXISTS a"))).toBe(false);
  });

  it("refuses to run when another instance holds the lock", async () => {
    const { connection, calls } = fakeConnection({ lock: 0 });
    await expect(runMigrations(connection, files)).rejects.toThrow(/Another instance/);
    expect(calls).toHaveLength(1);
    expect(MIGRATION_LOCK_NAME).toBe("zipshift_schema_migrations");
  });
});
