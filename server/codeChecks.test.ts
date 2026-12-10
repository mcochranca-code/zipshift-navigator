import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { RETIRED_FIELD_PATTERN } from "../shared/retiredFields";
import { planMigration } from "./db/migrate";

/**
 * Code checks for staff workflow PR 1 (privacy hardening, spec §6 and §8).
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const MIGRATION_HISTORY = ["server/migrations/", "db/cockroach-migrations/"];
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", ".vercel", "coverage"]);
const TEXT_FILE = /\.(ts|tsx|js|mjs|cjs|json|md|mmd|puml|sql|html|css|yml|yaml|txt|svg)$/i;

function repoFiles(): string[] {
  try {
    return execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  } catch {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(path.join(root, dir))) {
        if (SKIP_DIRS.has(entry)) continue;
        const relative = dir ? `${dir}/${entry}` : entry;
        if (statSync(path.join(root, relative)).isDirectory()) walk(relative);
        else files.push(relative);
      }
    };
    walk("");
    return files;
  }
}

const indexSource = readFileSync(path.join(here, "index.ts"), "utf8");

function routeBody(method: string, route: string) {
  const start = indexSource.indexOf(`app.${method}("${route}"`);
  expect(start, `${method.toUpperCase()} ${route}`).toBeGreaterThan(-1);
  const next = indexSource.indexOf("\n  app.", start + 10);
  return indexSource.slice(start, next === -1 ? undefined : next);
}

describe("retired score and adaptive branch stay retired (spec §6, PR 1)", () => {
  it("never appear outside the migration history", () => {
    const offenders: string[] = [];
    for (const file of repoFiles()) {
      if (MIGRATION_HISTORY.some((prefix) => file.startsWith(prefix))) continue;
      if (file.split("/").some((part) => SKIP_DIRS.has(part)) || !TEXT_FILE.test(file)) continue;
      let text: string;
      try { text = readFileSync(path.join(root, file), "utf8"); } catch { continue; }
      text.split("\n").forEach((line, index) => { if (RETIRED_FIELD_PATTERN.test(line)) offenders.push(`${file}:${index + 1}`); });
    }
    expect(offenders).toEqual([]);
  });

  it("are dropped by a forward migration (old migrations are never edited)", () => {
    const drop = readFileSync(path.join(here, "migrations/20261209_privacy_hardening_drop_retired_scores.sql"), "utf8");
    const steps = planMigration(drop);
    expect(steps.map((step) => step.kind)).toEqual(["drop_column", "drop_column", "drop_column", "drop_column"]);
    expect(steps.every((step) => step.kind === "drop_column" && RETIRED_FIELD_PATTERN.test(step.column))).toBe(true);
    // Archive (with its INSERTs) sorts before the drops.
    expect("20261209_privacy_hardening.sql" < "20261209_privacy_hardening_drop_retired_scores.sql").toBe(true);
  });
});

describe("every report and export goes through the shared small-cell helper or an approval", () => {
  const routes = Array.from(indexSource.matchAll(/app\.(get|post)\("(\/api\/[^"]+)"/g)).map(([, method, route]) => ({ method, route }));
  const reportRoutes = routes.filter(({ method, route }) => method === "get" && (/\/reports\//.test(route) || /\/export(\.[a-z]+)?$/.test(route) || /\.csv$/.test(route) || /^\/api\/research\/(access-outcomes|handoff-closure)/.test(route)));

  it("finds the report and export routes", () => {
    expect(reportRoutes.map(({ route }) => route)).toEqual(expect.arrayContaining([
      "/api/staff/reports/summary",
      "/api/staff/reports/field-test",
      "/api/staff/reports/zip-demand",
      "/api/staff/reports/export",
      "/api/research/access-outcomes",
      "/api/research/access-outcomes.csv",
      "/api/research/studies/:studyId/export.csv",
      "/api/research/handoff-closure",
      "/api/research/handoff-closure.csv",
    ]));
  });

  it("aggregate routes call a suppression builder; row-level exports require a second approver", () => {
    const SUPPRESSED = /build(Summary|FieldTest|ZipDemand)Report\(|loadAccessOutcomeReport\(|loadHandoffClosureReport\(/;
    const ROW_LEVEL_APPROVED = /consumeExportApproval\(/;
    // A single identified encounter PDF used in care, audited per download; it is not a report.
    const SINGLE_RECORD = new Set(["/api/staff/yellowbook/:encounterId/export.pdf"]);
    for (const { method, route } of reportRoutes) {
      if (SINGLE_RECORD.has(route)) continue;
      const body = routeBody(method, route);
      expect(SUPPRESSED.test(body) || ROW_LEVEL_APPROVED.test(body), `${route} must use suppressCells (via a report builder) or a second approver`).toBe(true);
    }
    expect(indexSource).toMatch(/buildAccessOutcomeReport\([\s\S]{0,300}?, MIN_CELL_SIZE\)/);
    // The CA-510 closure-code report (PR 3, addendum M-2) suppresses through the shared helper too.
    expect(indexSource).toMatch(/loadHandoffClosureReport = async[\s\S]{0,2500}?buildHandoffClosureReport\([\s\S]{0,200}?, MIN_CELL_SIZE\)/);
    expect(readFileSync(path.join(here, "handoffReports.ts"), "utf8")).toMatch(/suppressCells\(/);
  });

  it("no report keeps its own threshold", () => {
    expect(indexSource).not.toMatch(/minimumCohort:\s*3|count\s*<\s*3\b/);
    expect(readFileSync(path.join(here, "zipAnalytics.ts"), "utf8")).toMatch(/MIN_CELL_SIZE/);
  });
});

describe("access_audit is append-only", () => {
  it("is never updated or deleted by application code", () => {
    for (const file of repoFiles()) {
      if (!/^(server|shared|client\/src|scripts|api)\//.test(file) || !/\.(ts|tsx|mjs)$/.test(file) || /\.test\.tsx?$/.test(file)) continue;
      const text = readFileSync(path.join(root, file), "utf8");
      expect(text, file).not.toMatch(/(UPDATE|DELETE\s+FROM|TRUNCATE(\s+TABLE)?|DROP\s+TABLE)\s+`?access_audit\b/i);
    }
  });
});

describe("handoff_events is append-only (PR 3)", () => {
  it("is never updated or deleted by application code, and only inserted", () => {
    let inserts = 0;
    for (const file of repoFiles()) {
      if (!/^(server|shared|client\/src|scripts|api)\//.test(file) || !/\.(ts|tsx|mjs)$/.test(file) || /\.test\.tsx?$/.test(file)) continue;
      const text = readFileSync(path.join(root, file), "utf8");
      expect(text, file).not.toMatch(/(UPDATE|DELETE\s+FROM|TRUNCATE(\s+TABLE)?|DROP\s+TABLE|REPLACE\s+INTO)\s+`?handoff_events\b/i);
      inserts += (text.match(/INSERT INTO handoff_events\b/g) || []).length;
    }
    expect(inserts).toBeGreaterThan(0);
  });

  it("the migration keeps no free-text column on handoffs or their events", () => {
    const sql = readFileSync(path.join(here, "migrations/20261210_handoff_state_machine.sql"), "utf8");
    expect(sql).not.toMatch(/\b(note|notes|comment|free_text|client_name|phone|dob)\b\s+(TEXT|VARCHAR)/i);
  });
});
