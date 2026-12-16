/**
 * Super administrators: owner accounts named by email in the deployment
 * environment (SUPER_ADMIN_EMAILS, comma separated). Nothing is hard-coded and
 * no password is ever created here: the person signs in with the password they
 * chose, and the grant is applied idempotently at that sign-in.
 *
 * The grant is the top of the role model: the account becomes an `admin`
 * (every admin workspace and admin-only route) holding an active `org_admin`
 * membership in the default agency (every org-admin capability in
 * shared/permissions.ts). Staff rules still hold: two-step sign-in (MFA) is
 * required before any staff route opens, and an account an administrator has
 * deactivated (`app_users.is_active = FALSE`) can never sign in, so it is
 * never re-granted.
 */

type SqlValue = string | number | boolean | null;
type Executor = {
  query: (sql: string, params: SqlValue[]) => Promise<[unknown, unknown]>;
  execute: (sql: string, params: SqlValue[]) => Promise<[unknown, unknown]>;
};

const EMAIL_PATTERN = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/** Lower-cased, trimmed, valid emails from a comma/semicolon/whitespace separated list. */
export function parseSuperAdminEmails(raw: string | undefined | null): Set<string> {
  const emails = new Set<string>();
  for (const part of String(raw || "").split(/[\s,;]+/)) {
    const email = part.trim().toLowerCase();
    if (email && EMAIL_PATTERN.test(email)) emails.add(email);
  }
  return emails;
}

export function superAdminEmails(env: NodeJS.ProcessEnv = process.env): Set<string> {
  return parseSuperAdminEmails(env.SUPER_ADMIN_EMAILS);
}

export function superAdminAllowlistConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return superAdminEmails(env).size > 0;
}

export function isSuperAdminEmail(email: unknown, env: NodeJS.ProcessEnv = process.env): boolean {
  if (typeof email !== "string") return false;
  return superAdminEmails(env).has(email.trim().toLowerCase());
}

export type SuperAdminGrant = { granted: boolean; changed: boolean };

/**
 * Makes an allowlisted account a full-access administrator. Safe to call on
 * every sign-in: it writes only what is missing and reports whether anything
 * changed so the caller can audit the first grant.
 */
export async function ensureSuperAdmin(
  db: Executor,
  user: { id: string; email: string; role: string; specialistRole?: string | null },
  options: { agencyId: string; now: number; newId: () => string; env?: NodeJS.ProcessEnv }
): Promise<SuperAdminGrant> {
  if (!isSuperAdminEmail(user.email, options.env)) return { granted: false, changed: false };
  let changed = false;
  if (user.role !== "admin" || user.specialistRole) {
    await db.execute("UPDATE app_users SET role = 'admin', specialist_role = NULL, updated_at = ? WHERE id = ? AND is_active = TRUE", [options.now, user.id]);
    changed = true;
  }
  const [rows] = await db.query("SELECT id, role, is_active FROM staff_memberships WHERE user_id = ? AND agency_id = ? LIMIT 1", [user.id, options.agencyId]);
  const membership = (rows as Array<{ id: string; role: string; is_active: unknown }>)[0];
  if (!membership) {
    await db.execute(
      "INSERT INTO staff_memberships (id, user_id, agency_id, role, team, is_active, created_by, created_at, updated_at) VALUES (?, ?, ?, 'org_admin', NULL, TRUE, ?, ?, ?)",
      [options.newId(), user.id, options.agencyId, user.id, options.now, options.now]
    );
    changed = true;
  } else if (membership.role !== "org_admin" || !Number(membership.is_active)) {
    await db.execute("UPDATE staff_memberships SET role = 'org_admin', team = NULL, is_active = TRUE, updated_at = ? WHERE id = ?", [options.now, membership.id]);
    changed = true;
  }
  return { granted: true, changed };
}
