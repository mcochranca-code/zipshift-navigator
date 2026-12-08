-- GENERATED CANDIDATE DDL: review before applying to CockroachDB.
-- Source migration: 20261208_add_referral_status_lookup_limits.sql
-- This file was generated offline; it does not connect to or mutate any database.
-- Warnings are recorded in db/cockroach-migrations/manifest.json.
-- Public referral status lookup by code (brief (c)5).
-- Fixed-window rate limit buckets shared by every serverless instance.
-- bucket_key is a salted SHA-256 of the client IP and the day; raw IPs are never stored.
CREATE TABLE IF NOT EXISTS referral_status_lookup_limits (
  bucket_key VARCHAR(64) NOT NULL PRIMARY KEY,
  window_start BIGINT NOT NULL,
  request_count INT NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL,
  INDEX idx_referral_status_lookup_limits_updated (updated_at)
);
