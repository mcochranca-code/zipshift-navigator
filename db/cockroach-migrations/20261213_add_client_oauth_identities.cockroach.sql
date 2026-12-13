-- GENERATED CANDIDATE DDL: review before applying to CockroachDB.
-- Source migration: 20261213_add_client_oauth_identities.sql
-- This file was generated offline; it does not connect to or mutate any database.
-- Warnings are recorded in db/cockroach-migrations/manifest.json.
-- Client sign-in with Google and Microsoft (OpenID Connect, authorization code + PKCE).
-- MySQL 8 / TiDB / MariaDB compatible: CREATE TABLE IF NOT EXISTS, no ENUMs, no engine options.
-- Re-running is a no-op. Only client accounts are ever linked; staff keep password + MFA.

-- One row per linked provider identity. provider is 'google' or 'microsoft'; provider_subject is the
-- ID token's "sub" (stable per provider and app). email is the address the provider gave when the
-- identity was linked, kept for support; sign-in always matches on (provider, provider_subject).
CREATE TABLE IF NOT EXISTS user_oauth_identities (
  id CHAR(36) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  provider VARCHAR(24) NOT NULL,
  provider_subject VARCHAR(255) NOT NULL,
  email VARCHAR(255) NULL,
  created_at BIGINT NOT NULL,
  last_used_at BIGINT NULL,
  UNIQUE INDEX uq_user_oauth_provider_subject (provider, provider_subject),
  INDEX idx_user_oauth_user (user_id),
  CONSTRAINT fk_user_oauth_user FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE
);

-- Sign-in attempts in flight: SHA-256 of the state, the PKCE verifier and the nonce.
-- Single use (used_at), 10 minutes (expires_at); rows older than a day are pruned by the API.
CREATE TABLE IF NOT EXISTS oauth_login_states (
  state_hash CHAR(64) NOT NULL PRIMARY KEY,
  provider VARCHAR(24) NOT NULL,
  code_verifier VARCHAR(128) NOT NULL,
  nonce VARCHAR(128) NOT NULL,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  used_at BIGINT NULL,
  INDEX idx_oauth_login_states_expires (expires_at)
);
