-- GENERATED CANDIDATE DDL: review before applying to CockroachDB.
-- Source migration: 20261213_intake_pdf_flow.sql
-- This file was generated offline; it does not connect to or mutate any database.
-- Warnings are recorded in db/cockroach-migrations/manifest.json.
-- Fillable intake forms (docs/intake-pdf-flow.md).
-- 1. The blank official PDFs now ship with the app at /forms/intake/<file> (client/public/forms/intake);
--    the old /manus-storage/* URLs never resolved on Vercel. Existing rows are repointed here; the startup
--    seed (INTAKE_PACKET_SEEDS) writes the same URLs.
-- 2. intake_form_sessions: one fill of one form on a case (draft values, then signatures, then the completed PDF).
-- 3. intake_handoff_documents: which completed forms travelled with a handoff and which were withheld, and why.

UPDATE intake_packet_forms SET storage_url = '/forms/intake/00_Complete_Residential_Intake_Packet.pdf' WHERE slug = 'residential-admission-packet';
UPDATE intake_packet_forms SET storage_url = '/forms/intake/01_CalOMS_Admission.pdf' WHERE slug = 'caloms-admission';
UPDATE intake_packet_forms SET storage_url = '/forms/intake/02_TB_Screening_Consent.pdf' WHERE slug = 'tb-screening-consent';
UPDATE intake_packet_forms SET storage_url = '/forms/intake/03_ASAM_Medical_Necessity.pdf' WHERE slug = 'asam-medical-necessity';
UPDATE intake_packet_forms SET storage_url = '/forms/intake/04_BHRS_Materials_Acknowledgment.pdf' WHERE slug = 'bhrs-materials-acknowledgment';
UPDATE intake_packet_forms SET storage_url = '/forms/intake/42-CFR-Part-II-Provider-Consent-Form_DC_v2_Fillable.pdf' WHERE slug = '42-cfr-part-2-provider-consent';
UPDATE intake_packet_forms SET storage_url = '/forms/intake/California-HIPAA-Medical-Release-Form.pdf' WHERE slug = 'california-hipaa-medical-release';
UPDATE intake_packet_forms SET storage_url = '/forms/intake/DHCS_6236.pdf' WHERE slug = 'dhcs-6236';
UPDATE intake_packet_forms SET storage_url = '/forms/intake/adult_assessment.pdf' WHERE slug = 'adult-biopsychosocial-assessment';
UPDATE intake_packet_forms SET storage_url = '/forms/intake/cdph6247.pdf' WHERE slug = 'cdph-6247';

CREATE TABLE IF NOT EXISTS intake_form_sessions (
  id CHAR(36) NOT NULL PRIMARY KEY,
  case_id CHAR(36) NOT NULL,
  packet_id CHAR(36) NULL,
  packet_form_id CHAR(36) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'draft',
  values_json TEXT NOT NULL,
  version INT NOT NULL DEFAULT 0,
  care_document_id CHAR(36) NULL,
  completed_file_id CHAR(36) NULL,
  handoff_id CHAR(36) NULL,
  created_by CHAR(36) NOT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  completed_at BIGINT NULL,
  INDEX idx_intake_sessions_case (case_id, updated_at),
  INDEX idx_intake_sessions_packet (packet_id, packet_form_id),
  CONSTRAINT fk_intake_session_case FOREIGN KEY (case_id) REFERENCES referral_cases(id) ON DELETE CASCADE,
  CONSTRAINT fk_intake_session_packet FOREIGN KEY (packet_id) REFERENCES intake_packets(id) ON DELETE SET NULL,
  CONSTRAINT fk_intake_session_form FOREIGN KEY (packet_form_id) REFERENCES intake_packet_forms(id) ON DELETE RESTRICT,
  CONSTRAINT fk_intake_session_file FOREIGN KEY (completed_file_id) REFERENCES case_document_files(id) ON DELETE SET NULL,
  CONSTRAINT fk_intake_session_user FOREIGN KEY (created_by) REFERENCES app_users(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS intake_handoff_documents (
  id CHAR(36) NOT NULL PRIMARY KEY,
  handoff_id CHAR(36) NOT NULL,
  case_id CHAR(36) NOT NULL,
  session_id CHAR(36) NOT NULL,
  file_id CHAR(36) NULL,
  shared BOOLEAN NOT NULL DEFAULT FALSE,
  withheld_reason VARCHAR(48) NULL,
  part2 BOOLEAN NOT NULL DEFAULT FALSE,
  created_by CHAR(36) NOT NULL,
  created_at BIGINT NOT NULL,
  INDEX idx_intake_handoff_docs_handoff (handoff_id),
  INDEX idx_intake_handoff_docs_case (case_id, created_at),
  CONSTRAINT fk_intake_handoff_doc_case FOREIGN KEY (case_id) REFERENCES referral_cases(id) ON DELETE CASCADE,
  CONSTRAINT fk_intake_handoff_doc_session FOREIGN KEY (session_id) REFERENCES intake_form_sessions(id) ON DELETE CASCADE,
  CONSTRAINT fk_intake_handoff_doc_file FOREIGN KEY (file_id) REFERENCES case_document_files(id) ON DELETE SET NULL
);
