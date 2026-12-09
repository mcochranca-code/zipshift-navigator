-- GENERATED CANDIDATE DDL: review before applying to CockroachDB.
-- Source migration: 20261209_privacy_hardening.sql
-- This file was generated offline; it does not connect to or mutate any database.
-- Warnings are recorded in db/cockroach-migrations/manifest.json.
-- Staff workflow PR 1: privacy hardening (spec section 6).
-- MySQL 8 / TiDB / MariaDB compatible: CREATE TABLE IF NOT EXISTS, one change per ALTER clause
-- (the runner guards each clause), no ENUMs, no triggers, no engine options. Re-running is a no-op.

-- Append-only access audit: identified case views, exports and approvals, break-glass (with reason),
-- account / role / MFA / invite changes, and sign-ins. The API only ever inserts rows here.
-- Targets are record IDs; rows never carry client names, contact details, or case free text.
CREATE TABLE IF NOT EXISTS access_audit (
  id CHAR(36) NOT NULL PRIMARY KEY,
  actor_user_id CHAR(36) NULL,
  actor_role VARCHAR(40) NULL,
  access_tier VARCHAR(20) NULL,
  action VARCHAR(60) NOT NULL,
  target_type VARCHAR(40) NULL,
  target_id VARCHAR(120) NULL,
  reason VARCHAR(500) NULL,
  http_method VARCHAR(8) NULL,
  http_status INT NULL,
  details_json TEXT NULL,
  build_id VARCHAR(80) NULL,
  created_at BIGINT NOT NULL,
  INDEX idx_access_audit_actor_time (actor_user_id, created_at),
  INDEX idx_access_audit_target_time (target_type, target_id, created_at),
  INDEX idx_access_audit_action_time (action, created_at)
);

-- Second-approver exports: pending -> approved | denied; an approval is single-use (used_at).
-- scope_type is 'agency' (identified case CSV) or 'study' (pseudonymous study CSV).
CREATE TABLE IF NOT EXISTS export_approvals (
  id CHAR(36) NOT NULL PRIMARY KEY,
  export_type VARCHAR(60) NOT NULL,
  scope_type VARCHAR(20) NOT NULL,
  scope_id VARCHAR(64) NOT NULL,
  reason VARCHAR(500) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  requested_by CHAR(36) NOT NULL,
  requested_role VARCHAR(40) NULL,
  requested_at BIGINT NOT NULL,
  decided_by CHAR(36) NULL,
  decided_at BIGINT NULL,
  decision_note VARCHAR(500) NULL,
  used_at BIGINT NULL,
  build_id VARCHAR(80) NULL,
  INDEX idx_export_approvals_requester (requested_by, requested_at),
  INDEX idx_export_approvals_status (status, requested_at)
);

-- Build ID stamped on events (git SHA now; STUDY_BUILD_ID during a study window).
ALTER TABLE field_test_events ADD COLUMN IF NOT EXISTS build_id VARCHAR(80) NULL;
ALTER TABLE case_events ADD COLUMN IF NOT EXISTS build_id VARCHAR(80) NULL;

-- The identified case CSV is agency-scoped. The agencies work adds and backfills the same
-- column; both migrations are guarded, so whichever runs second is a no-op for it.
ALTER TABLE referral_cases ADD COLUMN IF NOT EXISTS agency_id CHAR(36) NULL;

-- Retired scores: archive the values before the columns are dropped in
-- 20261209_privacy_hardening_drop_retired_scores.sql (kept in a separate file so a
-- partial failure there never re-runs an archive step against a dropped column).
CREATE TABLE IF NOT EXISTS retired_field_archive (
  id CHAR(36) NOT NULL PRIMARY KEY,
  source_table VARCHAR(64) NOT NULL,
  record_id VARCHAR(64) NOT NULL,
  field_name VARCHAR(64) NOT NULL,
  value_text TEXT NULL,
  archived_at BIGINT NOT NULL,
  UNIQUE INDEX uq_retired_field_archive (source_table, record_id, field_name)
);

INSERT INTO retired_field_archive (id, source_table, record_id, field_name, value_text, archived_at)
SELECT UUID(), 'yellowbook_encounters', y.id, 'hsai_score', CAST(y.hsai_score AS CHAR), UNIX_TIMESTAMP() * 1000
FROM yellowbook_encounters y
WHERE y.hsai_score IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM retired_field_archive a WHERE a.source_table = 'yellowbook_encounters' AND a.record_id = y.id AND a.field_name = 'hsai_score');

INSERT INTO retired_field_archive (id, source_table, record_id, field_name, value_text, archived_at)
SELECT UUID(), 'yellowbook_encounters', y.id, 'hsai_domains_json', y.hsai_domains_json, UNIX_TIMESTAMP() * 1000
FROM yellowbook_encounters y
WHERE y.hsai_domains_json IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM retired_field_archive a WHERE a.source_table = 'yellowbook_encounters' AND a.record_id = y.id AND a.field_name = 'hsai_domains_json');

INSERT INTO retired_field_archive (id, source_table, record_id, field_name, value_text, archived_at)
SELECT UUID(), 'yellowbook_encounters', y.id, 'adaptive_branch', y.adaptive_branch, UNIX_TIMESTAMP() * 1000
FROM yellowbook_encounters y
WHERE y.adaptive_branch IS NOT NULL AND y.adaptive_branch <> 'general-navigation'
  AND NOT EXISTS (SELECT 1 FROM retired_field_archive a WHERE a.source_table = 'yellowbook_encounters' AND a.record_id = y.id AND a.field_name = 'adaptive_branch');

INSERT INTO retired_field_archive (id, source_table, record_id, field_name, value_text, archived_at)
SELECT UUID(), 'directory_resources', d.id, 'hsai_score', CAST(d.hsai_score AS CHAR), UNIX_TIMESTAMP() * 1000
FROM directory_resources d
WHERE d.hsai_score IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM retired_field_archive a WHERE a.source_table = 'directory_resources' AND a.record_id = d.id AND a.field_name = 'hsai_score');
