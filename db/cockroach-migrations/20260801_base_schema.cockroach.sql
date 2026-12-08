-- GENERATED CANDIDATE DDL: review before applying to CockroachDB.
-- Source migration: 20260801_base_schema.sql
-- This file was generated offline; it does not connect to or mutate any database.
-- Warnings are recorded in db/cockroach-migrations/manifest.json.
-- ZipShift base schema: the core tables every later migration builds on.
-- Earlier deployments created these tables outside source control; this file makes a
-- fresh database (for example TiDB Cloud Starter) complete from migrations alone.
-- Every statement is CREATE TABLE IF NOT EXISTS, so applying it to an existing
-- database changes nothing. Columns that later migrations add are intentionally absent
-- here (for example app_users.specialist_role and referral_cases.study_id).
-- Portable across MySQL 8, TiDB, and MariaDB: no ENUMs, engine options, or MariaDB-only syntax.

CREATE TABLE IF NOT EXISTS app_users (
  id CHAR(36) NOT NULL PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  display_name VARCHAR(120) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(24) NOT NULL DEFAULT 'client',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  UNIQUE INDEX uq_app_users_email (email),
  INDEX idx_app_users_role_active (role, is_active)
);

CREATE TABLE IF NOT EXISTS app_sessions (
  id CHAR(64) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  expires_at BIGINT NOT NULL,
  created_at BIGINT NOT NULL,
  INDEX idx_app_sessions_user (user_id),
  INDEX idx_app_sessions_expiry (expires_at),
  CONSTRAINT fk_app_sessions_user FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS client_profiles (
  user_id CHAR(36) NOT NULL PRIMARY KEY,
  phone VARCHAR(40) NULL,
  city VARCHAR(120) NULL,
  language VARCHAR(40) NULL,
  accessibility_json TEXT NULL,
  updated_at BIGINT NOT NULL,
  CONSTRAINT fk_client_profiles_user FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS saved_resources (
  user_id CHAR(36) NOT NULL,
  provider_id VARCHAR(180) NOT NULL,
  created_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, provider_id),
  CONSTRAINT fk_saved_resources_user FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS referral_cases (
  id CHAR(36) NOT NULL PRIMARY KEY,
  case_number VARCHAR(40) NOT NULL,
  client_id CHAR(36) NULL,
  provider_id VARCHAR(180) NULL,
  service_category VARCHAR(120) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'new',
  priority VARCHAR(16) NOT NULL DEFAULT 'standard',
  assigned_to CHAR(36) NULL,
  intake_json TEXT NULL,
  resolution_notes TEXT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  closed_at BIGINT NULL,
  UNIQUE INDEX uq_referral_cases_number (case_number),
  INDEX idx_referral_cases_client (client_id, created_at),
  INDEX idx_referral_cases_status (status, created_at)
);

CREATE TABLE IF NOT EXISTS case_events (
  id CHAR(36) NOT NULL PRIMARY KEY,
  case_id CHAR(36) NOT NULL,
  actor_user_id CHAR(36) NULL,
  event_type VARCHAR(80) NOT NULL,
  event_data_json TEXT NULL,
  note TEXT NULL,
  created_at BIGINT NOT NULL,
  INDEX idx_case_events_case_created (case_id, created_at),
  INDEX idx_case_events_type (event_type)
);

CREATE TABLE IF NOT EXISTS yellowbook_encounters (
  id CHAR(36) NOT NULL PRIMARY KEY,
  case_id CHAR(36) NOT NULL,
  patient_name VARCHAR(180) NOT NULL,
  chief_complaint TEXT NULL,
  narrative TEXT NULL,
  encounter_status VARCHAR(24) NOT NULL DEFAULT 'active',
  privacy_mode BOOLEAN NOT NULL DEFAULT FALSE,
  adaptive_branch VARCHAR(80) NOT NULL DEFAULT 'general-navigation',
  hsai_score DECIMAL(6,2) NULL,
  hsai_domains_json TEXT NULL,
  encounter_json TEXT NULL,
  plan_json TEXT NULL,
  pause_report_json TEXT NULL,
  created_by CHAR(36) NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  paused_at BIGINT NULL,
  INDEX idx_yellowbook_case (case_id, updated_at)
);

CREATE TABLE IF NOT EXISTS access_feedback (
  id CHAR(36) NOT NULL PRIMARY KEY,
  client_id CHAR(36) NULL,
  case_id CHAR(36) NULL,
  access_rating VARCHAR(40) NULL,
  barriers_json TEXT NULL,
  narrative TEXT NULL,
  created_at BIGINT NOT NULL,
  INDEX idx_access_feedback_case (case_id),
  INDEX idx_access_feedback_created (created_at)
);

CREATE TABLE IF NOT EXISTS generated_reports (
  id CHAR(36) NOT NULL PRIMARY KEY,
  requested_by CHAR(36) NOT NULL,
  report_type VARCHAR(80) NOT NULL,
  filters_json TEXT NULL,
  created_at BIGINT NOT NULL,
  INDEX idx_generated_reports_requester (requested_by, created_at)
);

CREATE TABLE IF NOT EXISTS directory_resources (
  id CHAR(36) NOT NULL PRIMARY KEY,
  source_id VARCHAR(120) NOT NULL,
  canonical_provider_id VARCHAR(120) NULL,
  name VARCHAR(255) NOT NULL,
  category VARCHAR(120) NOT NULL,
  city VARCHAR(120) NOT NULL,
  zip VARCHAR(10) NULL,
  address VARCHAR(255) NULL,
  phone VARCHAR(60) NULL,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  hsai_score DECIMAL(6,2) NULL,
  transit_burden VARCHAR(40) NULL,
  required_docs_json TEXT NULL,
  latitude DOUBLE NULL,
  longitude DOUBLE NULL,
  intake_notes TEXT NULL,
  access_outcome TEXT NULL,
  service_notes TEXT NULL,
  source VARCHAR(80) NOT NULL,
  imported_at BIGINT NOT NULL,
  UNIQUE INDEX uq_directory_resources_source (source_id),
  INDEX idx_directory_resources_city_name (city, name),
  INDEX idx_directory_resources_category (category)
);

CREATE TABLE IF NOT EXISTS provider_operating_requirements (
  provider_id VARCHAR(120) NOT NULL PRIMARY KEY,
  provider_name VARCHAR(255) NOT NULL,
  schedule_summary TEXT NULL,
  verification_state VARCHAR(40) NULL,
  source_document VARCHAR(255) NULL
);

CREATE TABLE IF NOT EXISTS zip_search_aggregates (
  search_date DATE NOT NULL,
  zip_code CHAR(5) NOT NULL,
  search_count INT NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (search_date, zip_code)
);
