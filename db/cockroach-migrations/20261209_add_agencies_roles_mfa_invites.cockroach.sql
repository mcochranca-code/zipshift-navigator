-- GENERATED CANDIDATE DDL: review before applying to CockroachDB.
-- Source migration: 20261209_add_agencies_roles_mfa_invites.sql
-- This file was generated offline; it does not connect to or mutate any database.
-- Warnings are recorded in db/cockroach-migrations/manifest.json.
-- Staff workflow PR 2: agencies, agency-scoped staff roles, invites, MFA, staff sessions,
-- login lockout, break-glass access, and the brand-color contrast fix.
-- MySQL 8 / TiDB / MariaDB compatible: CREATE TABLE IF NOT EXISTS, one change per ALTER clause
-- (the runner guards each clause), no ENUMs, no engine options. Re-running is a no-op.

-- An organization (the program) contains agencies; partner agencies receive handoffs.
CREATE TABLE IF NOT EXISTS agencies (
  id CHAR(36) NOT NULL PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  agency_type VARCHAR(24) NOT NULL DEFAULT 'program',
  county VARCHAR(80) NULL,
  dsa_status VARCHAR(24) NOT NULL DEFAULT 'none',
  dsa_signed_on DATE NULL,
  ack_mode VARCHAR(24) NOT NULL DEFAULT 'on_platform',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by CHAR(36) NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  UNIQUE INDEX uq_agencies_name (name),
  INDEX idx_agencies_type_active (agency_type, is_active)
);

-- Every existing case, handoff, and staff account is placed in this agency.
INSERT INTO agencies (id, name, agency_type, county, dsa_status, ack_mode, is_active, created_by, created_at, updated_at)
SELECT '00000000-0000-4000-8000-000000000001', 'Default agency', 'program', 'Stanislaus', 'none', 'on_platform', TRUE, NULL, UNIX_TIMESTAMP() * 1000, UNIX_TIMESTAMP() * 1000
FROM (SELECT 1 AS seed) AS seed_row
WHERE NOT EXISTS (SELECT 1 FROM agencies WHERE id = '00000000-0000-4000-8000-000000000001');

-- One row per staff member per agency. role is one of the 10 roles in shared/permissions.ts;
-- team (SUD, BH, medical, residential, intake, peer, coordination) is an attribute, not a role.
CREATE TABLE IF NOT EXISTS staff_memberships (
  id CHAR(36) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  agency_id CHAR(36) NOT NULL,
  role VARCHAR(32) NOT NULL,
  team VARCHAR(40) NULL,
  caseload_cap INT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by CHAR(36) NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  UNIQUE INDEX uq_staff_membership_user_agency (user_id, agency_id),
  INDEX idx_staff_membership_agency_role (agency_id, role, is_active),
  CONSTRAINT fk_staff_membership_user FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE,
  CONSTRAINT fk_staff_membership_agency FOREIGN KEY (agency_id) REFERENCES agencies(id) ON DELETE RESTRICT
);

-- Safe default role mapping for existing staff (spec section 1 backfill):
-- admin -> org_admin; peer_support_specialist -> peer; intake_specialist / care_coordinator -> navigator;
-- any other specialist -> clinical (team kept); research-only -> researcher.
INSERT INTO staff_memberships (id, user_id, agency_id, role, team, caseload_cap, is_active, created_by, created_at, updated_at)
SELECT UUID(), u.id, '00000000-0000-4000-8000-000000000001',
  CASE
    WHEN u.role = 'admin' THEN 'org_admin'
    WHEN u.specialist_role = 'peer_support_specialist' THEN 'peer'
    WHEN u.specialist_role IN ('intake_specialist', 'care_coordinator') THEN 'navigator'
    WHEN u.specialist_role IS NOT NULL AND u.specialist_role <> '' THEN 'clinical'
    ELSE 'researcher'
  END,
  NULLIF(u.specialist_role, ''), NULL, TRUE, NULL, UNIX_TIMESTAMP() * 1000, UNIX_TIMESTAMP() * 1000
FROM app_users u
WHERE u.role IN ('admin', 'researcher')
  AND NOT EXISTS (SELECT 1 FROM staff_memberships m WHERE m.user_id = u.id);

-- Invite-only staff accounts: an emailed single-use token (stored as SHA-256), valid 72 h,
-- with role and agency preset. Admins never type another person's password.
CREATE TABLE IF NOT EXISTS invites (
  id CHAR(36) NOT NULL PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  display_name VARCHAR(120) NULL,
  role VARCHAR(32) NOT NULL,
  agency_id CHAR(36) NOT NULL,
  team VARCHAR(40) NULL,
  token_hash CHAR(64) NOT NULL,
  created_by CHAR(36) NULL,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  accepted_at BIGINT NULL,
  accepted_user_id CHAR(36) NULL,
  revoked_at BIGINT NULL,
  UNIQUE INDEX uq_invites_token (token_hash),
  INDEX idx_invites_email (email),
  INDEX idx_invites_agency_created (agency_id, created_at),
  CONSTRAINT fk_invites_agency FOREIGN KEY (agency_id) REFERENCES agencies(id) ON DELETE RESTRICT
);

-- TOTP factor per user. The secret is AES-256-GCM encrypted with MFA_ENCRYPTION_KEY.
CREATE TABLE IF NOT EXISTS staff_mfa_factors (
  user_id CHAR(36) NOT NULL PRIMARY KEY,
  factor_type VARCHAR(16) NOT NULL DEFAULT 'totp',
  secret_ciphertext VARCHAR(512) NOT NULL,
  enabled_at BIGINT NULL,
  last_used_step BIGINT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  CONSTRAINT fk_staff_mfa_user FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE
);

-- Ten single-use recovery codes per enrollment, stored as SHA-256.
CREATE TABLE IF NOT EXISTS staff_mfa_recovery_codes (
  id CHAR(36) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  code_hash CHAR(64) NOT NULL,
  used_at BIGINT NULL,
  created_at BIGINT NOT NULL,
  UNIQUE INDEX uq_staff_mfa_recovery_code (code_hash),
  INDEX idx_staff_mfa_recovery_user (user_id, used_at),
  CONSTRAINT fk_staff_mfa_recovery_user FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE
);

-- Short-lived second-step tokens issued correct password, before a session exists.
CREATE TABLE IF NOT EXISTS mfa_challenges (
  id CHAR(36) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  expires_at BIGINT NOT NULL,
  used_at BIGINT NULL,
  created_at BIGINT NOT NULL,
  UNIQUE INDEX uq_mfa_challenges_token (token_hash),
  INDEX idx_mfa_challenges_user (user_id, expires_at),
  CONSTRAINT fk_mfa_challenges_user FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE
);

-- Staff sessions: 12 h absolute, 30 min idle, MFA verified before staff routes open.
ALTER TABLE app_sessions ADD COLUMN IF NOT EXISTS last_seen_at BIGINT NULL;
ALTER TABLE app_sessions ADD COLUMN IF NOT EXISTS mfa_verified_at BIGINT NULL;
ALTER TABLE app_sessions ADD COLUMN IF NOT EXISTS is_staff BOOLEAN NOT NULL DEFAULT FALSE;

-- Lockout failed logins, for 15 minutes.
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS failed_login_count INT NOT NULL DEFAULT 0;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS locked_until BIGINT NULL;

-- Case scoping: every case belongs to an agency; workers see their own caseload.
ALTER TABLE referral_cases ADD COLUMN IF NOT EXISTS agency_id CHAR(36) NULL;
CREATE INDEX IF NOT EXISTS idx_referral_cases_agency ON referral_cases (agency_id, status, updated_at);
UPDATE referral_cases SET agency_id = '00000000-0000-4000-8000-000000000001' WHERE agency_id IS NULL;

-- Handoffs carry sending and receiving agencies so partner intake sees only its own.
ALTER TABLE care_team_handoffs ADD COLUMN IF NOT EXISTS from_agency_id CHAR(36) NULL;
ALTER TABLE care_team_handoffs ADD COLUMN IF NOT EXISTS to_agency_id CHAR(36) NULL;
CREATE INDEX IF NOT EXISTS idx_care_handoff_to_agency ON care_team_handoffs (to_agency_id, status, created_at);
UPDATE care_team_handoffs SET from_agency_id = '00000000-0000-4000-8000-000000000001' WHERE from_agency_id IS NULL;
UPDATE care_team_handoffs SET to_agency_id = '00000000-0000-4000-8000-000000000001' WHERE to_agency_id IS NULL;

-- Break-glass: an org admin opens one case for 1 hour with a typed reason; audited, supervisors notified.
CREATE TABLE IF NOT EXISTS break_glass_grants (
  id CHAR(36) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  case_id CHAR(36) NOT NULL,
  reason VARCHAR(500) NOT NULL,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  revoked_at BIGINT NULL,
  INDEX idx_break_glass_user_case (user_id, case_id, expires_at),
  CONSTRAINT fk_break_glass_user FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE,
  CONSTRAINT fk_break_glass_case FOREIGN KEY (case_id) REFERENCES referral_cases(id) ON DELETE CASCADE
);

-- Owned staff notices (break-glass alerts to supervisors). Messages never carry client identifiers.
CREATE TABLE IF NOT EXISTS staff_notifications (
  id CHAR(36) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  kind VARCHAR(40) NOT NULL,
  case_id CHAR(36) NULL,
  message VARCHAR(500) NOT NULL,
  created_at BIGINT NOT NULL,
  read_at BIGINT NULL,
  INDEX idx_staff_notifications_user (user_id, read_at, created_at),
  CONSTRAINT fk_staff_notifications_user FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE
);

-- Brand contrast fix: #159d92 is 3.35:1 on white; the new default #0d8077 is 4.80:1.
UPDATE admin_global_settings SET value_json = '"#0d8077"' WHERE setting_key = 'brandColor' AND LOWER(value_json) = '"#159d92"';
