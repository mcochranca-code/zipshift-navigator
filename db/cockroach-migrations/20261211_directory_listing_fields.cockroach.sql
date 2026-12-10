-- GENERATED CANDIDATE DDL: review before applying to CockroachDB.
-- Source migration: 20261211_directory_listing_fields.sql
-- This file was generated offline; it does not connect to or mutate any database.
-- Warnings are recorded in db/cockroach-migrations/manifest.json.
-- Directory: per-listing access fields for the public resource directory (staff workflow spec,
-- addendum 2026-12-09, items C-2 document inventory and M-3 language-access route).
-- MySQL 8 / TiDB / MariaDB compatible: one change per ALTER clause, no ENUMs, no engine options.
-- The migration runner guards each ADD COLUMN / ADD INDEX with an information_schema lookup, so
-- re-running is a no-op. Existing rows keep NULLs, which the API reads as "not stated".
--
-- language_access      'yes' | 'no' | 'not stated'  (Spanish intake route)
-- interpreter_on_request 'yes' | 'no' | 'not stated'
-- documents_json       JSONB array of {type, label, level}, or the strings "not stated" / "withheld for safety"
-- documents_disclosed  'yes' | 'no' | 'not stated' | 'withheld for safety'  (listed before the visit)
-- walk_in              'yes' | 'appointment' | 'walk-in or appointment' | 'not stated'
-- verification_status  'public source, not staff-verified' until a person checks the listing
-- is_sensitive         TRUE for domestic-violence and other safety listings, never sent to the public

ALTER TABLE directory_resources ADD COLUMN IF NOT EXISTS language_access VARCHAR(16) NULL;
ALTER TABLE directory_resources ADD COLUMN IF NOT EXISTS interpreter_on_request VARCHAR(16) NULL;
ALTER TABLE directory_resources ADD COLUMN IF NOT EXISTS documents_json JSONB NULL;
ALTER TABLE directory_resources ADD COLUMN IF NOT EXISTS documents_disclosed VARCHAR(24) NULL;
ALTER TABLE directory_resources ADD COLUMN IF NOT EXISTS walk_in VARCHAR(32) NULL;
ALTER TABLE directory_resources ADD COLUMN IF NOT EXISTS cost VARCHAR(160) NULL;
ALTER TABLE directory_resources ADD COLUMN IF NOT EXISTS transit_route VARCHAR(160) NULL;
ALTER TABLE directory_resources ADD COLUMN IF NOT EXISTS verification_status VARCHAR(64) NULL;
ALTER TABLE directory_resources ADD COLUMN IF NOT EXISTS hours_text VARCHAR(255) NULL;
ALTER TABLE directory_resources ADD COLUMN IF NOT EXISTS eligibility_text TEXT NULL;
ALTER TABLE directory_resources ADD COLUMN IF NOT EXISTS source_url VARCHAR(500) NULL;
ALTER TABLE directory_resources ADD COLUMN IF NOT EXISTS access_date DATE NULL;
ALTER TABLE directory_resources ADD COLUMN IF NOT EXISTS baseline_listing_id VARCHAR(16) NULL;
ALTER TABLE directory_resources ADD COLUMN IF NOT EXISTS is_sensitive BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_directory_resources_baseline ON directory_resources (baseline_listing_id);
