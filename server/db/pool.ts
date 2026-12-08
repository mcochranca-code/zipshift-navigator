import { createPool, type Pool } from "mysql2/promise";
import { DatabaseConfigError, hasDatabaseConfig, mysqlOptionsFromEnv } from "./config";

/** Thrown when a request needs the database but none is configured (or the configuration is invalid). */
export class DatabaseUnavailableError extends Error {
  readonly code: "db_unconfigured" | "db_misconfigured" | "db_unavailable";
  constructor(code: DatabaseUnavailableError["code"], message: string) {
    super(message);
    this.name = "DatabaseUnavailableError";
    this.code = code;
  }
}

let pool: Pool | undefined;

/** True when any database setting is present (it may still be invalid; see getMySqlPool). */
export function isDatabaseConfigured(env: Record<string, string | undefined> = process.env) {
  return hasDatabaseConfig(env);
}

/**
 * The process-wide MySQL pool, created on first use. Creating a mysql2 pool opens no
 * connection, so cold starts that never touch the database never connect.
 */
export function getMySqlPool(): Pool {
  if (pool) return pool;
  let options;
  try {
    options = mysqlOptionsFromEnv();
  } catch (error) {
    if (error instanceof DatabaseConfigError) throw new DatabaseUnavailableError("db_misconfigured", error.message);
    throw error;
  }
  if (!options) throw new DatabaseUnavailableError("db_unconfigured", "The database is not configured.");
  pool = createPool(options);
  return pool;
}

/**
 * A Pool-shaped handle that resolves the real pool lazily on each call, so modules can
 * hold `db` at import time without connecting (or failing) before a request needs it.
 */
export const lazyPool: Pool = new Proxy({} as Pool, {
  get(_target, property) {
    const real = getMySqlPool() as unknown as Record<PropertyKey, unknown>;
    const value = real[property];
    return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(real) : value;
  },
});

/** Closes and forgets the pool (tests, graceful shutdown). */
export async function closeMySqlPool() {
  const current = pool;
  pool = undefined;
  if (current) await current.end();
}

/** Network/connection failures that mean "database unreachable" rather than a bad query. */
const CONNECTION_ERROR_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ETIMEDOUT",
  "EPIPE",
  "PROTOCOL_CONNECTION_LOST",
  "PROTOCOL_SEQUENCE_TIMEOUT",
  "ER_ACCESS_DENIED_ERROR",
  "ER_BAD_DB_ERROR",
  "ER_CON_COUNT_ERROR",
  "HANDSHAKE_SSL_ERROR",
  "HANDSHAKE_NO_SSL_SUPPORT",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "CERT_HAS_EXPIRED",
]);

export function isDatabaseConnectionError(error: unknown) {
  if (error instanceof DatabaseUnavailableError) return true;
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && CONNECTION_ERROR_CODES.has(code);
}
