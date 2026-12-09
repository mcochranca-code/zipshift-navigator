import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Idempotent SQL migration runner for MySQL 8, TiDB, and MariaDB.
 *
 * - Runs every server/migrations/*.sql file once, in filename order (with the explicit
 *   dependency overrides below), and records each in `schema_migrations`.
 * - Serialized across instances with GET_LOCK, so concurrent cold starts never race.
 * - The source files use some MariaDB-only conveniences (`ADD COLUMN IF NOT EXISTS`,
 *   `ADD INDEX IF NOT EXISTS`) and multi-clause ALTERs. MySQL 8 rejects the IF NOT EXISTS
 *   forms, so the runner rewrites each ALTER clause into a portable statement guarded by an
 *   information_schema lookup. Re-running a file against a schema that already has its
 *   columns, indexes, or constraints is therefore a no-op on every supported engine.
 */

export const MIGRATION_LOCK_NAME = "zipshift_schema_migrations";
export const MIGRATIONS_TABLE = "schema_migrations";

/**
 * Files that must run after another file even though they sort earlier.
 * case_tasks has a foreign key to case_milestones, which the next file creates.
 */
export const RUN_AFTER: Record<string, string> = {
  "20261006_add_case_tasks_milestone_links.sql": "20261006_add_longitudinal_milestone_permissions.sql",
};

export type MigrationFile = { name: string; sql: string; checksum: string };

/** Minimal connection surface the runner needs (a mysql2 PoolConnection satisfies it). */
export interface MigrationConnection {
  query(sql: string, params?: unknown[]): Promise<[unknown, unknown]>;
}

export type MigrationResult = { applied: string[]; skipped: string[] };

/** Orders migration filenames: lexical, then moves each RUN_AFTER file directly after its dependency. */
export function orderMigrationNames(names: string[]) {
  const ordered = [...names].sort();
  for (const [file, dependency] of Object.entries(RUN_AFTER)) {
    const fileIndex = ordered.indexOf(file);
    const dependencyIndex = ordered.indexOf(dependency);
    if (fileIndex === -1 || dependencyIndex === -1 || fileIndex > dependencyIndex) continue;
    ordered.splice(fileIndex, 1);
    ordered.splice(ordered.indexOf(dependency) + 1, 0, file);
  }
  return ordered;
}

/** Splits a SQL file into statements, dropping comments. Semicolons inside quotes are preserved. */
export function splitSqlStatements(source: string) {
  const statements: string[] = [];
  let current = "";
  let quote: string | null = null;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    const next = source[index + 1];
    if (!quote && character === "-" && next === "-") {
      const end = source.indexOf("\n", index);
      index = end === -1 ? source.length : end - 1;
      continue;
    }
    if (!quote && character === "/" && next === "*") {
      const end = source.indexOf("*/", index + 2);
      index = end === -1 ? source.length : end + 1;
      continue;
    }
    if (quote) {
      if (character === "\\") {
        current += character + (next ?? "");
        index += 1;
        continue;
      }
      if (character === quote) quote = null;
    } else if (character === "'" || character === '"' || character === "`") {
      quote = character;
    } else if (character === ";") {
      if (current.trim()) statements.push(current.trim());
      current = "";
      continue;
    }
    current += character;
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

/** Splits an ALTER TABLE body on top-level commas (commas inside parentheses stay). */
export function splitAlterClauses(body: string) {
  const clauses: string[] = [];
  let depth = 0;
  let current = "";
  for (const character of body) {
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (character === "," && depth === 0) {
      clauses.push(current.trim());
      current = "";
      continue;
    }
    current += character;
  }
  if (current.trim()) clauses.push(current.trim());
  return clauses;
}

const IDENT = "`?([A-Za-z0-9_]+)`?";

/** A portable step: run `sql` unless the guard finds the object already exists. */
export type MigrationStep =
  | { kind: "sql"; sql: string }
  | { kind: "column"; table: string; column: string; sql: string }
  | { kind: "index"; table: string; index: string; sql: string }
  | { kind: "constraint"; table: string; constraint: string; sql: string }
  /** Runs only when the column still exists (MySQL 8 has no DROP COLUMN IF EXISTS). */
  | { kind: "drop_column"; table: string; column: string; sql: string };

/** Rewrites one statement into portable, individually guarded steps. */
export function planStatement(statement: string): MigrationStep[] {
  const alter = new RegExp(`^ALTER\\s+TABLE\\s+${IDENT}\\s+([\\s\\S]+)$`, "i").exec(statement.trim());
  if (!alter) return [{ kind: "sql", sql: statement }];
  const table = alter[1];
  return splitAlterClauses(alter[2]).map((clause): MigrationStep => {
    const column = new RegExp(`^ADD\\s+(?:COLUMN\\s+)?(?:IF\\s+NOT\\s+EXISTS\\s+)?${IDENT}\\s+([\\s\\S]+)$`, "i").exec(clause);
    const index = new RegExp(`^ADD\\s+(UNIQUE\\s+)?(?:INDEX|KEY)\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${IDENT}\\s*(\\([\\s\\S]+)$`, "i").exec(clause);
    const dropColumn = new RegExp(`^DROP\\s+(?:COLUMN\\s+)?(?:IF\\s+EXISTS\\s+)?${IDENT}$`, "i").exec(clause);
    if (dropColumn && !/^(PRIMARY|FOREIGN|INDEX|KEY|CONSTRAINT|CHECK)$/i.test(dropColumn[1])) {
      return { kind: "drop_column", table, column: dropColumn[1], sql: `ALTER TABLE \`${table}\` DROP COLUMN \`${dropColumn[1]}\`` };
    }
    const constraint = new RegExp(`^ADD\\s+CONSTRAINT\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${IDENT}\\s+([\\s\\S]+)$`, "i").exec(clause);
    if (index) {
      return { kind: "index", table, index: index[2], sql: `ALTER TABLE \`${table}\` ADD ${index[1] ? "UNIQUE " : ""}INDEX \`${index[2]}\` ${index[3].trim()}` };
    }
    if (constraint) {
      return { kind: "constraint", table, constraint: constraint[1], sql: `ALTER TABLE \`${table}\` ADD CONSTRAINT \`${constraint[1]}\` ${constraint[2].trim()}` };
    }
    // "ADD PRIMARY KEY", "ADD FOREIGN KEY", "ADD UNIQUE (...)" etc. are not column definitions.
    if (column && !/^(PRIMARY|FOREIGN|UNIQUE|INDEX|KEY|CONSTRAINT|FULLTEXT|SPATIAL|CHECK)$/i.test(column[1])) {
      return { kind: "column", table, column: column[1], sql: `ALTER TABLE \`${table}\` ADD COLUMN \`${column[1]}\` ${column[2].trim()}` };
    }
    return { kind: "sql", sql: `ALTER TABLE \`${table}\` ${clause}` };
  });
}

/** Expands a whole migration file into its portable steps. */
export function planMigration(sql: string) {
  return splitSqlStatements(sql).flatMap(planStatement);
}

async function rowsOf(connection: MigrationConnection, sql: string, params: unknown[] = []) {
  const [rows] = await connection.query(sql, params);
  return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : [];
}

async function stepAlreadyApplied(connection: MigrationConnection, step: MigrationStep) {
  if (step.kind === "column") {
    return (await rowsOf(connection, "SELECT 1 AS present FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1", [step.table, step.column])).length > 0;
  }
  if (step.kind === "index") {
    return (await rowsOf(connection, "SELECT 1 AS present FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1", [step.table, step.index])).length > 0;
  }
  if (step.kind === "constraint") {
    return (await rowsOf(connection, "SELECT 1 AS present FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = ? LIMIT 1", [step.table, step.constraint])).length > 0;
  }
  if (step.kind === "drop_column") {
    return (await rowsOf(connection, "SELECT 1 AS present FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1", [step.table, step.column])).length === 0;
  }
  return false;
}

/** MySQL error numbers that mean "this object already exists", treated as already applied. */
const ALREADY_EXISTS_ERRNOS = new Set([1050, 1060, 1061, 1826, 1022]);

async function runStep(connection: MigrationConnection, step: MigrationStep) {
  if (await stepAlreadyApplied(connection, step)) return;
  try {
    await connection.query(step.sql);
  } catch (error) {
    const errno = (error as { errno?: unknown }).errno;
    if (typeof errno === "number" && ALREADY_EXISTS_ERRNOS.has(errno)) return;
    // 1091: "Can't DROP; check that column/key exists" — the column is already gone.
    if (step.kind === "drop_column" && errno === 1091) return;
    throw error;
  }
}

function checksum(sql: string) {
  return createHash("sha256").update(sql).digest("hex");
}

/** Where the .sql files live: next to the source, in the deployed function bundle, or in a Docker image. */
export function migrationsDirectoryCandidates() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return [
    process.env.MIGRATIONS_DIR,
    path.resolve(process.cwd(), "server/migrations"),
    path.resolve(here, "../migrations"),
    path.resolve(here, "migrations"),
    path.resolve(here, "../server/migrations"),
  ].filter((candidate): candidate is string => Boolean(candidate));
}

/** Loads every migration file in run order. */
export function loadMigrationFiles(directory = migrationsDirectoryCandidates().find((candidate) => existsSync(candidate))): MigrationFile[] {
  if (!directory) throw new Error("The server/migrations directory was not found in this deployment.");
  const names = orderMigrationNames(readdirSync(directory).filter((name) => name.endsWith(".sql")));
  return names.map((name) => {
    const sql = readFileSync(path.join(directory, name), "utf8");
    return { name, sql, checksum: checksum(sql) };
  });
}

/**
 * Applies pending migrations on one connection while holding GET_LOCK.
 * Throws when the lock cannot be taken within lockTimeoutSeconds, so the caller can retry later.
 */
export async function runMigrations(connection: MigrationConnection, files: MigrationFile[], { lockTimeoutSeconds = 10, log = console.log }: { lockTimeoutSeconds?: number; log?: (message: string) => void } = {}): Promise<MigrationResult> {
  const lockRows = await rowsOf(connection, "SELECT GET_LOCK(?, ?) AS acquired", [MIGRATION_LOCK_NAME, lockTimeoutSeconds]);
  if (Number(lockRows[0]?.acquired) !== 1) throw new Error("Another instance is applying database migrations; try again shortly.");
  const result: MigrationResult = { applied: [], skipped: [] };
  try {
    await connection.query(`CREATE TABLE IF NOT EXISTS ${MIGRATIONS_TABLE} (
      name VARCHAR(255) NOT NULL PRIMARY KEY,
      checksum CHAR(64) NOT NULL,
      applied_at BIGINT NOT NULL
    )`);
    const appliedRows = await rowsOf(connection, `SELECT name FROM ${MIGRATIONS_TABLE}`);
    const applied = new Set(appliedRows.map((row) => String(row.name)));
    for (const file of files) {
      if (applied.has(file.name)) {
        result.skipped.push(file.name);
        continue;
      }
      for (const step of planMigration(file.sql)) await runStep(connection, step);
      await connection.query(`INSERT INTO ${MIGRATIONS_TABLE} (name, checksum, applied_at) VALUES (?, ?, ?)`, [file.name, file.checksum, Date.now()]);
      result.applied.push(file.name);
      log(`Applied database migration ${file.name}`);
    }
    return result;
  } finally {
    try {
      await connection.query("SELECT RELEASE_LOCK(?)", [MIGRATION_LOCK_NAME]);
    } catch {
      // The lock is released when the connection closes anyway.
    }
  }
}
