-- GENERATED CANDIDATE DDL: review before applying to CockroachDB.
-- Source migration: 20261210_handoff_state_machine.sql
-- This file was generated offline; it does not connect to or mutate any database.
-- Warnings are recorded in db/cockroach-migrations/manifest.json.
-- Staff workflow PR 3: handoff state machine, append-only handoff events, owned work items,
-- and signed single-use partner acknowledgement links (spec section 2; addendum M-2).
-- MySQL 8 / TiDB / MariaDB compatible: CREATE TABLE IF NOT EXISTS only, no ENUMs, no engine
-- options, no MariaDB-only syntax. Re-running is a no-op.
--
-- No new PHI: handoffs hold codes, agency and directory IDs, and timestamps. There is no free-text
-- note column. The packet is assembled on read from the existing case and directory records.

CREATE TABLE IF NOT EXISTS handoffs (
  id CHAR(36) NOT NULL PRIMARY KEY,
  case_id CHAR(36) NOT NULL,
  sequence_no INT NOT NULL DEFAULT 1,
  previous_handoff_id CHAR(36) NULL,
  handoff_type VARCHAR(16) NOT NULL,
  research_code VARCHAR(16) NOT NULL,
  research_subtype VARCHAR(16) NULL,
  state VARCHAR(20) NOT NULL DEFAULT 'draft',
  priority VARCHAR(12) NOT NULL DEFAULT 'standard',
  service_category VARCHAR(120) NULL,
  provider_id VARCHAR(180) NULL,
  from_agency_id CHAR(36) NOT NULL,
  to_agency_id CHAR(36) NULL,
  to_team VARCHAR(40) NULL,
  loop_tracking BOOLEAN NOT NULL DEFAULT FALSE,
  eligibility_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  capacity_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  share_identifiers_consent BOOLEAN NOT NULL DEFAULT FALSE,
  next_step VARCHAR(32) NULL,
  decline_reason VARCHAR(24) NULL,
  dead_end_reason VARCHAR(24) NULL,
  withdrawn_by VARCHAR(12) NULL,
  close_reason VARCHAR(24) NULL,
  closed_from VARCHAR(20) NULL,
  created_by CHAR(36) NOT NULL,
  created_at BIGINT NOT NULL,
  sent_at BIGINT NULL,
  received_at BIGINT NULL,
  accepted_at BIGINT NULL,
  declined_at BIGINT NULL,
  contact_made_at BIGINT NULL,
  service_started_at BIGINT NULL,
  dead_end_at BIGINT NULL,
  withdrawn_at BIGINT NULL,
  lost_contact_at BIGINT NULL,
  closed_at BIGINT NULL,
  updated_at BIGINT NOT NULL,
  version INT NOT NULL DEFAULT 0,
  INDEX idx_handoffs_case_created (case_id, created_at),
  INDEX idx_handoffs_to_agency_state (to_agency_id, state, sent_at),
  INDEX idx_handoffs_from_agency_sent (from_agency_id, sent_at),
  INDEX idx_handoffs_state_sent (state, sent_at),
  CONSTRAINT fk_handoffs_case FOREIGN KEY (case_id) REFERENCES referral_cases(id) ON DELETE CASCADE
);

-- Append-only: one row per transition, never updated or deleted (test-enforced).
CREATE TABLE IF NOT EXISTS handoff_events (
  id CHAR(36) NOT NULL PRIMARY KEY,
  handoff_id CHAR(36) NOT NULL,
  case_id CHAR(36) NOT NULL,
  from_state VARCHAR(20) NULL,
  to_state VARCHAR(20) NOT NULL,
  reason VARCHAR(24) NULL,
  confirmation VARCHAR(16) NULL,
  actor_user_id CHAR(36) NULL,
  actor_role VARCHAR(32) NULL,
  actor_kind VARCHAR(20) NOT NULL,
  occurred_at BIGINT NOT NULL,
  recorded_at BIGINT NOT NULL,
  build_id VARCHAR(80) NULL,
  idempotency_key VARCHAR(80) NULL,
  mapping_json TEXT NULL,
  UNIQUE INDEX uq_handoff_events_idempotency (handoff_id, idempotency_key),
  INDEX idx_handoff_events_handoff_time (handoff_id, recorded_at),
  INDEX idx_handoff_events_case_time (case_id, recorded_at),
  CONSTRAINT fk_handoff_events_handoff FOREIGN KEY (handoff_id) REFERENCES handoffs(id) ON DELETE CASCADE
);

-- Owned work items (owner, due_at, source, state). PR 3 writes them for handoff timers;
-- PR 4 builds "My day" on top of them.
CREATE TABLE IF NOT EXISTS work_items (
  id CHAR(36) NOT NULL PRIMARY KEY,
  source_type VARCHAR(24) NOT NULL,
  source_id CHAR(36) NOT NULL,
  case_id CHAR(36) NULL,
  kind VARCHAR(24) NOT NULL,
  owner_user_id CHAR(36) NULL,
  owner_agency_id CHAR(36) NULL,
  owner_role VARCHAR(32) NULL,
  owner_team VARCHAR(40) NULL,
  state VARCHAR(12) NOT NULL DEFAULT 'open',
  due_at BIGINT NULL,
  escalate_at BIGINT NULL,
  payload_json TEXT NULL,
  created_at BIGINT NOT NULL,
  completed_at BIGINT NULL,
  completed_by CHAR(36) NULL,
  INDEX idx_work_items_owner_user (owner_user_id, state, due_at),
  INDEX idx_work_items_owner_agency (owner_agency_id, state, due_at),
  INDEX idx_work_items_source (source_type, source_id, state),
  INDEX idx_work_items_role (owner_role, state, due_at)
);

-- Signed single-use acknowledgement links for off-platform agencies. Only the SHA-256 of the
-- token is stored. A link expires days and is spent by its first action.
CREATE TABLE IF NOT EXISTS handoff_ack_links (
  id CHAR(36) NOT NULL PRIMARY KEY,
  handoff_id CHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL,
  created_by CHAR(36) NOT NULL,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  used_at BIGINT NULL,
  used_action VARCHAR(16) NULL,
  revoked_at BIGINT NULL,
  UNIQUE INDEX uq_handoff_ack_links_token (token_hash),
  INDEX idx_handoff_ack_links_handoff (handoff_id, used_at),
  CONSTRAINT fk_handoff_ack_links_handoff FOREIGN KEY (handoff_id) REFERENCES handoffs(id) ON DELETE CASCADE
);
