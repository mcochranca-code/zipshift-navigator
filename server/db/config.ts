import type { PoolOptions } from "mysql2/promise";

/**
 * MySQL-compatible connection settings for ZipShift (TiDB Cloud Starter, MySQL 8, or MariaDB).
 *
 * Two ways to configure it (DATABASE_URL wins when both are set; a DATABASE_URL that is not a
 * valid URL or still holds <placeholders> is ignored with a warning):
 *   1. DATABASE_URL: mysql://user:password@host:port/database
 *      - `?ssl=<url-encoded JSON>` passes explicit mysql2 TLS options.
 *      - `?ssl=false` or `?sslmode=disable` turns TLS off (local development only).
 *      - Otherwise TLS is required for every non-local host.
 *   2. DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME as separate values (password pasted raw,
 *      no URL-encoding). DB_PORT defaults to 4000 for *.tidbcloud.com hosts and 3306 otherwise.
 *
 * TLS uses Node's bundled/system CA store (TiDB Cloud serves a certificate chained to
 * ISRG Root X1), TLSv1.2 minimum, and always verifies the server certificate.
 * Set DB_SSL=false only for a database on localhost.
 */

export const REQUIRED_TLS = Object.freeze({ minVersion: "TLSv1.2", rejectUnauthorized: true });
export const SEPARATE_DB_VARS = ["DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME"] as const;

type Env = Record<string, string | undefined>;

export class DatabaseConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DatabaseConfigError";
  }
}

function present(value: string | undefined): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isLocalHost(host: string) {
  return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(host.toLowerCase());
}

function defaultPort(host: string) {
  return /\.tidbcloud\.com$/i.test(host) ? 4000 : 3306;
}

function parsePort(value: string | undefined, fallback: number) {
  if (!present(value)) return fallback;
  const port = Number(value.trim());
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new DatabaseConfigError("The database port is invalid.");
  return port;
}

function tlsDisabledByEnv(env: Env) {
  return ["false", "0", "off", "disable", "disabled"].includes((env.DB_SSL || "").trim().toLowerCase());
}

/** Pool size: small on serverless (each warm instance keeps its own pool), larger for a long-running server. */
export function poolSize(env: Env = process.env) {
  const configured = Number(env.DB_POOL_SIZE);
  if (Number.isInteger(configured) && configured > 0) return Math.min(configured, 20);
  return env.VERCEL ? 2 : 8;
}

function poolDefaults(env: Env): Partial<PoolOptions> {
  return {
    waitForConnections: true,
    connectionLimit: poolSize(env),
    maxIdle: env.VERCEL ? 1 : poolSize(env),
    idleTimeout: 60_000,
    queueLimit: 0,
    enableKeepAlive: true,
    connectTimeout: 10_000,
  };
}

function resolveTls(host: string, requested: unknown, env: Env): PoolOptions["ssl"] | undefined {
  if (requested === false) {
    if (!isLocalHost(host)) throw new DatabaseConfigError("TLS can only be disabled for a database on localhost.");
    return undefined;
  }
  if (requested && typeof requested === "object") return { ...REQUIRED_TLS, ...(requested as Record<string, unknown>) } as PoolOptions["ssl"];
  if (tlsDisabledByEnv(env)) {
    if (!isLocalHost(host)) throw new DatabaseConfigError("DB_SSL=false is only allowed for a database on localhost.");
    return undefined;
  }
  // Local development databases usually have no certificate; everything else must use verified TLS.
  return isLocalHost(host) ? undefined : { ...REQUIRED_TLS };
}

export function mysqlOptionsFromUrl(connectionUrl: string, env: Env = process.env): PoolOptions {
  let url: URL;
  try {
    url = new URL(connectionUrl);
  } catch {
    throw new DatabaseConfigError("DATABASE_URL is not a valid URL.");
  }
  if (!["mysql:", "mysql2:"].includes(url.protocol)) throw new DatabaseConfigError("DATABASE_URL must use a mysql:// URL.");
  const host = url.hostname;
  if (!host) throw new DatabaseConfigError("DATABASE_URL is missing the host.");
  let requested: unknown;
  const sslValue = url.searchParams.get("ssl");
  const sslMode = (url.searchParams.get("sslmode") || url.searchParams.get("ssl-mode") || "").toLowerCase();
  if (sslValue !== null) {
    if (["false", "0", "off"].includes(sslValue.toLowerCase())) requested = false;
    else if (["true", "1", "on"].includes(sslValue.toLowerCase())) requested = {};
    else {
      try {
        requested = JSON.parse(sslValue);
      } catch {
        throw new DatabaseConfigError("The DATABASE_URL ssl parameter is not valid JSON.");
      }
      if (!requested || typeof requested !== "object" || Array.isArray(requested)) throw new DatabaseConfigError("The DATABASE_URL ssl parameter is not valid JSON.");
    }
  } else if (sslMode === "disable" || sslMode === "disabled") {
    requested = false;
  } else if (sslMode) {
    requested = {};
  }
  return {
    host,
    port: parsePort(url.port, defaultPort(host)),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.replace(/^\//, "")),
    ssl: resolveTls(host, requested, env),
    ...poolDefaults(env),
  };
}

export function mysqlOptionsFromParts(env: Env = process.env): PoolOptions {
  const missing = SEPARATE_DB_VARS.filter((name) => !present(env[name]));
  if (missing.length) throw new DatabaseConfigError(`Database settings are incomplete; missing ${missing.join(", ")}.`);
  const host = env.DB_HOST!.trim();
  return {
    host,
    port: parsePort(env.DB_PORT, defaultPort(host)),
    user: env.DB_USER!.trim(),
    // The password is used exactly as pasted (no trimming, no URL-decoding).
    password: env.DB_PASSWORD,
    database: env.DB_NAME!.trim(),
    ssl: resolveTls(host, undefined, env),
    ...poolDefaults(env),
  };
}

const warnedDatabaseUrls = new Set<string>();

/**
 * Why a database URL can't be used, or "" when it can. A value that is not a URL, or that still
 * holds template placeholders such as mysql://<user>:<password>@<host>:3306/<database>, is unusable.
 */
export function databaseUrlProblem(value: string): string {
  if (/[<>]/.test(value)) return "it still contains template placeholders (< or >)";
  try {
    new URL(value);
  } catch {
    return "it is not a valid URL";
  }
  return "";
}

/**
 * The named URL variable (DATABASE_URL, LEGACY_DATABASE_URL, COCKROACH_DATABASE_URL) as a usable
 * string, or null. An unusable value is treated as unset, with one warning per variable and value,
 * so the DB_* variables (or "unconfigured") apply instead of every request failing on a pasted example.
 */
export function usableUrlVariable(name: string, env: Env = process.env, warn: (message: string) => void = console.warn): string | null {
  const raw = env[name];
  if (!present(raw)) return null;
  const value = raw.trim();
  const reason = databaseUrlProblem(value);
  if (!reason) return value;
  const fingerprint = `${name}:${reason}:${value.length}`;
  if (!warnedDatabaseUrls.has(fingerprint)) {
    warnedDatabaseUrls.add(fingerprint);
    // Never log the value itself: it may hold a password.
    warn(`ZipShift: ignoring ${name} because ${reason}; ${name === "DATABASE_URL" ? "using DB_* settings instead if they are set" : "falling back to the primary database (DATABASE_URL or DB_*)"}.`);
  }
  return null;
}

/** DATABASE_URL as a usable string, or null (see usableUrlVariable). */
export function usableDatabaseUrl(env: Env = process.env, warn: (message: string) => void = console.warn): string | null {
  return usableUrlVariable("DATABASE_URL", env, warn);
}

/** True when a usable DATABASE_URL or any of the separate DB_* variables is set. */
export function hasDatabaseConfig(env: Env = process.env) {
  return usableDatabaseUrl(env) !== null || SEPARATE_DB_VARS.some((name) => present(env[name])) || present(env.DB_PORT);
}

/**
 * Resolve mysql2 pool options from the environment.
 * Returns null when nothing is configured; throws DatabaseConfigError when the configuration is present but invalid.
 */
export function mysqlOptionsFromEnv(env: Env = process.env): PoolOptions | null {
  const url = usableDatabaseUrl(env);
  if (url) return mysqlOptionsFromUrl(url, env);
  if (hasDatabaseConfig(env)) return mysqlOptionsFromParts(env);
  return null;
}
