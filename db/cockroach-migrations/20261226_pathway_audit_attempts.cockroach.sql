-- GENERATED CANDIDATE DDL: review before applying to CockroachDB.
-- Source migration: 20261226_pathway_audit_attempts.sql
-- This file was generated offline; it does not connect to or mutate any database.
-- Warnings are recorded in db/cockroach-migrations/manifest.json.
-- Pathway-audit task events (The Route to Help, Appendix D3; docs/research-alignment-2026-12.md).
-- One row = one rater's coding of one audit attempt (a scenario tried against one directory listing
-- through one channel). Two raters coding the same attempt share attempt_key and differ by rater_id,
-- so inter-rater agreement can be computed per item. Append-only: an adjudication is a new row, so
-- original ratings are never erased. No client or participant data: auditors test public routes,
-- and notes_redacted is stripped of personal details before it is stored.

CREATE TABLE IF NOT EXISTS pathway_audit_attempts (
  id CHAR(36) NOT NULL PRIMARY KEY,
  study_id CHAR(36) NOT NULL,
  attempt_key VARCHAR(64) NOT NULL,
  rater_id VARCHAR(64) NOT NULL,
  scenario_id VARCHAR(64) NOT NULL,
  scenario_version VARCHAR(32) NULL,
  listing_id VARCHAR(64) NOT NULL,
  channel VARCHAR(24) NOT NULL,
  attempt_date VARCHAR(10) NOT NULL,
  start_at BIGINT NULL,
  end_at BIGINT NULL,
  elapsed_seconds INT NULL,
  event_sequence_json TEXT NOT NULL,
  contact_status VARCHAR(32) NOT NULL,
  requirement_encountered VARCHAR(32) NOT NULL,
  redirect_destination VARCHAR(160) NULL,
  capacity_status_observed VARCHAR(24) NULL,
  actionable_contact BOOLEAN NOT NULL DEFAULT FALSE,
  dead_end BOOLEAN NOT NULL DEFAULT FALSE,
  failure_reason VARCHAR(32) NOT NULL,
  missingness_code VARCHAR(24) NULL,
  condition_assignment VARCHAR(32) NULL,
  tool_version VARCHAR(64) NULL,
  protocol_version VARCHAR(32) NULL,
  notes_redacted TEXT NULL,
  recorded_by CHAR(36) NOT NULL,
  created_at BIGINT NOT NULL,
  INDEX idx_pathway_audit_study (study_id, created_at),
  INDEX idx_pathway_audit_attempt (study_id, attempt_key, rater_id),
  CONSTRAINT fk_pathway_audit_study FOREIGN KEY (study_id) REFERENCES studies(id) ON DELETE CASCADE,
  CONSTRAINT fk_pathway_audit_user FOREIGN KEY (recorded_by) REFERENCES app_users(id) ON DELETE RESTRICT
);
