import { describe, expect, it } from "vitest";
import { vi } from "vitest";
import { DatabaseConfigError, REQUIRED_TLS, hasDatabaseConfig, mysqlOptionsFromEnv, poolSize, usableDatabaseUrl } from "./config";

describe("database configuration", () => {
  it("returns null when nothing is configured", () => {
    expect(hasDatabaseConfig({})).toBe(false);
    expect(mysqlOptionsFromEnv({})).toBeNull();
  });

  it("requires verified TLS for a TiDB Cloud DATABASE_URL and defaults to port 4000", () => {
    const options = mysqlOptionsFromEnv({ DATABASE_URL: "mysql://user.root:p%40ss@gateway01.us-west-2.prod.aws.tidbcloud.com/zipshift" })!;
    expect(options).toMatchObject({ host: "gateway01.us-west-2.prod.aws.tidbcloud.com", port: 4000, user: "user.root", password: "p@ss", database: "zipshift" });
    expect(options.ssl).toEqual({ ...REQUIRED_TLS });
  });

  it("builds options from separate DB_* variables with TLS and the raw password", () => {
    const options = mysqlOptionsFromEnv({ DB_HOST: "gateway01.eu-central-1.prod.aws.tidbcloud.com", DB_PORT: "4000", DB_USER: "abc.root", DB_PASSWORD: " p@ss%20word ", DB_NAME: "zipshift" })!;
    expect(options).toMatchObject({ port: 4000, user: "abc.root", password: " p@ss%20word ", database: "zipshift" });
    expect(options.ssl).toMatchObject({ rejectUnauthorized: true, minVersion: "TLSv1.2" });
  });

  it("lets DATABASE_URL win over DB_* and honors an explicit ssl JSON parameter", () => {
    const ssl = encodeURIComponent(JSON.stringify({ rejectUnauthorized: true, minVersion: "TLSv1.3" }));
    const options = mysqlOptionsFromEnv({ DATABASE_URL: `mysql://u:p@db.example.com:3306/app?ssl=${ssl}`, DB_HOST: "ignored.example.com" })!;
    expect(options.host).toBe("db.example.com");
    expect(options.ssl).toMatchObject({ rejectUnauthorized: true, minVersion: "TLSv1.3" });
  });

  it("only allows plaintext connections to localhost", () => {
    expect(mysqlOptionsFromEnv({ DATABASE_URL: "mysql://root@127.0.0.1:3306/zipshift" })!.ssl).toBeUndefined();
    expect(() => mysqlOptionsFromEnv({ DATABASE_URL: "mysql://u:p@db.example.com/app?ssl=false" })).toThrow(DatabaseConfigError);
    expect(() => mysqlOptionsFromEnv({ DB_HOST: "db.example.com", DB_USER: "u", DB_PASSWORD: "p", DB_NAME: "n", DB_SSL: "false" })).toThrow(DatabaseConfigError);
  });

  it("reports incomplete DB_* settings without echoing values", () => {
    expect(() => mysqlOptionsFromEnv({ DB_HOST: "db.example.com", DB_PASSWORD: "secret-value" })).toThrow(/missing DB_USER, DB_NAME/);
    try {
      mysqlOptionsFromEnv({ DB_HOST: "db.example.com", DB_PASSWORD: "secret-value" });
    } catch (error) {
      expect(String(error)).not.toContain("secret-value");
    }
  });

  it("rejects non-MySQL URLs and invalid ports", () => {
    expect(() => mysqlOptionsFromEnv({ DATABASE_URL: "postgresql://u:p@db.example.com/app" })).toThrow(DatabaseConfigError);
    expect(() => mysqlOptionsFromEnv({ DB_HOST: "db.example.com", DB_PORT: "99999", DB_USER: "u", DB_PASSWORD: "p", DB_NAME: "n" })).toThrow(/port/);
  });

  it("keeps the pool small on Vercel", () => {
    expect(poolSize({ VERCEL: "1" })).toBe(2);
    expect(poolSize({})).toBe(8);
    expect(poolSize({ VERCEL: "1", DB_POOL_SIZE: "4" })).toBe(4);
  });

  it("treats a template or unparseable DATABASE_URL as unset, warns once without the value, and falls back to DB_*", () => {
    const template = "mysql://<user>:<password>@<host>:3306/<database>";
    const warnings: string[] = [];
    expect(usableDatabaseUrl({ DATABASE_URL: template }, (message) => warnings.push(message))).toBeNull();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/placeholders/);
    expect(warnings[0]).not.toContain("<password>");
    expect(usableDatabaseUrl({ DATABASE_URL: "not a url at all" }, (message) => warnings.push(message))).toBeNull();
    expect(warnings[1]).toMatch(/not a valid URL/);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      expect(hasDatabaseConfig({ DATABASE_URL: template })).toBe(false);
      expect(mysqlOptionsFromEnv({ DATABASE_URL: template })).toBeNull();
      const fallback = mysqlOptionsFromEnv({ DATABASE_URL: template, DB_HOST: "gateway01.us-west-2.prod.aws.tidbcloud.com", DB_USER: "u.root", DB_PASSWORD: "p<w>", DB_NAME: "zipshift" })!;
      expect(fallback).toMatchObject({ host: "gateway01.us-west-2.prod.aws.tidbcloud.com", port: 4000, user: "u.root", password: "p<w>", database: "zipshift" });
    } finally {
      warn.mockRestore();
    }
  });
});
