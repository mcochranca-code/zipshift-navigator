-- Staff workflow PR 1: drop the retired HSAI score and adaptive-branch columns (brief (e)2, (e)3;
-- RtH App. S; MtR R10). Their values were archived to retired_field_archive by
-- 20261209_privacy_hardening.sql, which sorts and runs first.
-- One DROP per ALTER (TiDB). MySQL 8 has no DROP COLUMN IF EXISTS, so the runner checks
-- information_schema and skips a column that is already gone; re-running is a no-op.
ALTER TABLE yellowbook_encounters DROP COLUMN hsai_score;
ALTER TABLE yellowbook_encounters DROP COLUMN hsai_domains_json;
ALTER TABLE yellowbook_encounters DROP COLUMN adaptive_branch;
ALTER TABLE directory_resources DROP COLUMN hsai_score;
