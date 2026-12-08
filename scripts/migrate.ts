/**
 * Applies server/migrations to the configured database (DATABASE_URL or DB_*), the same way
 * the API does on a cold start. Safe to re-run: applied files are tracked in schema_migrations
 * and every ALTER clause is guarded, so it works on MySQL 8, TiDB, and MariaDB.
 *
 *   pnpm db:migrate
 */
import { closeMySqlPool, getMySqlPool } from "../server/db/pool";
import { loadMigrationFiles, runMigrations } from "../server/db/migrate";

const connection = await getMySqlPool().getConnection();
try {
  const result = await runMigrations(connection, loadMigrationFiles(), { lockTimeoutSeconds: 30 });
  console.log(`Migrations complete: ${result.applied.length} applied, ${result.skipped.length} already applied.`);
} catch (error) {
  console.error("Migration failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  connection.release();
  await closeMySqlPool();
}
