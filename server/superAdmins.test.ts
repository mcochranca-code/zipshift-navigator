import { describe, expect, it } from "vitest";
import { ensureSuperAdmin, isSuperAdminEmail, parseSuperAdminEmails, superAdminAllowlistConfigured } from "./superAdmins";

const AGENCY = "00000000-0000-4000-8000-000000000001";

function fakeDb(membership: Record<string, unknown> | null) {
  const writes: Array<{ sql: string; params: unknown[] }> = [];
  return {
    writes,
    query: async () => [membership ? [membership] : [], []] as [unknown, unknown],
    execute: async (sql: string, params: unknown[]) => { writes.push({ sql, params }); return [{ affectedRows: 1 }, []] as [unknown, unknown]; },
  };
}

describe("SUPER_ADMIN_EMAILS parsing", () => {
  it("normalises case and whitespace, accepts comma/semicolon/space lists, and drops junk", () => {
    expect([...parseSuperAdminEmails(" Owner@Example.org ,second@example.org;third@example.org  not-an-email ,, ")]).toEqual(["owner@example.org", "second@example.org", "third@example.org"]);
    expect(parseSuperAdminEmails(undefined).size).toBe(0);
    expect(parseSuperAdminEmails("").size).toBe(0);
  });

  it("matches only listed emails, case-insensitively", () => {
    const env = { SUPER_ADMIN_EMAILS: "Owner@Example.org" } as NodeJS.ProcessEnv;
    expect(isSuperAdminEmail("owner@example.org", env)).toBe(true);
    expect(isSuperAdminEmail("  OWNER@example.org ", env)).toBe(true);
    expect(isSuperAdminEmail("owner@example.org.evil.test", env)).toBe(false);
    expect(isSuperAdminEmail("other@example.org", env)).toBe(false);
    expect(isSuperAdminEmail(undefined, env)).toBe(false);
    expect(superAdminAllowlistConfigured(env)).toBe(true);
    expect(superAdminAllowlistConfigured({} as NodeJS.ProcessEnv)).toBe(false);
  });
});

describe("ensureSuperAdmin", () => {
  const env = { SUPER_ADMIN_EMAILS: "owner@example.org" } as NodeJS.ProcessEnv;
  const options = { agencyId: AGENCY, now: 1000, newId: () => "new-membership", env };

  it("does nothing for an email that is not listed", async () => {
    const db = fakeDb(null);
    expect(await ensureSuperAdmin(db, { id: "u1", email: "client@example.org", role: "client" }, options)).toEqual({ granted: false, changed: false });
    expect(db.writes).toEqual([]);
  });

  it("promotes a client to admin and adds an org_admin membership in the default agency", async () => {
    const db = fakeDb(null);
    expect(await ensureSuperAdmin(db, { id: "u1", email: "Owner@example.org", role: "client" }, options)).toEqual({ granted: true, changed: true });
    expect(db.writes[0].sql).toMatch(/^UPDATE app_users SET role = 'admin', specialist_role = NULL/);
    expect(db.writes[0].sql).toContain("is_active = TRUE");
    expect(db.writes[1].sql).toMatch(/^INSERT INTO staff_memberships .*'org_admin'/);
    expect(db.writes[1].params.slice(0, 3)).toEqual(["new-membership", "u1", AGENCY]);
  });

  it("is idempotent once the account is already a full admin", async () => {
    const db = fakeDb({ id: "m1", role: "org_admin", is_active: 1 });
    expect(await ensureSuperAdmin(db, { id: "u1", email: "owner@example.org", role: "admin", specialistRole: null }, options)).toEqual({ granted: true, changed: false });
    expect(db.writes).toEqual([]);
  });

  it("restores an inactive or lower membership to org_admin", async () => {
    const db = fakeDb({ id: "m1", role: "navigator", is_active: 0 });
    expect(await ensureSuperAdmin(db, { id: "u1", email: "owner@example.org", role: "admin" }, options)).toEqual({ granted: true, changed: true });
    expect(db.writes).toHaveLength(1);
    expect(db.writes[0].sql).toMatch(/^UPDATE staff_memberships SET role = 'org_admin', team = NULL, is_active = TRUE/);
    expect(db.writes[0].params).toEqual([1000, "m1"]);
  });
});
