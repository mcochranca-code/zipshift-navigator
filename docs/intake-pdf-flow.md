# Fillable intake packet: real PDFs, signature popup, handoff

Staff fill the official intake PDFs online with a client, collect the client's and then the staff member's drawn signature in a popup, and get the official PDF back filled, flattened and signed on the case. From there the case (and the documents it is allowed to carry) is handed off through the handoff state machine (`docs/handoffs.md`).

## The forms

The ten blank official PDFs ship with the app in `client/public/forms/intake/` and are served at `/forms/intake/<file>`. Vercel serves them as static files ahead of the SPA rewrite; the API function also bundles them (`vercel.json` `includeFiles`) so it can fill them, and falls back to fetching them from the site. The service worker does not precache them (3.5 MB).

`INTAKE_PACKET_SEEDS` (server/index.ts) points `storage_url` at those paths, and `20261213_intake_pdf_flow.sql` repoints existing `intake_packet_forms` rows (the old `/manus-storage/*` URLs never resolved on Vercel).

Every one of the ten has real AcroForm fields. `scripts/build-intake-manifests.py` reads them (pypdf + poppler) into `shared/intakeForms/manifests.json`: field name, cleaned-up label (the field's tooltip when it means something, otherwise the words printed next to it on the page), type (text, textarea, date, checkbox, radio with its printed option labels, dropdown, signature), page, max length, and the hand-mapped signature slots. Re-run it if a form is replaced.

| Form | Fields | Signature slots stamped | Fill |
|---|---|---|---|
| Complete Residential Intake Packet (25 pp.) | 399 | resident + staff on each of 13 sections | in place |
| CalOMS Admission | 36 | patient, intake counselor | in place |
| TB Screening and Consent | 26 | patient, staff witness | in place |
| ASAM / Medical Necessity | 29 | LPHA (staff) name, signature, date | in place |
| BHRS Materials Acknowledgment | 29 | patient, intake staff | in place |
| 42 CFR Part 2 Provider Consent | 13 | patient signature + printed name | in place |
| California HIPAA Medical Release (EN + ES) | 61 | client on both the English and the Spanish signature block | in place |
| DHCS 6236 | 79 | member signature + date | in place |
| Adult Biopsychosocial Assessment | 195 | clinician signature + date | in place |
| CDPH 6247 | 38 | individual | completion record (see below) |

Labels on two scanned-and-OCR'd forms are approximate: the adult assessment's medication table and parts of its substance-use grid, and a few DHCS 6236 boxes. The substance-use grid is labelled "Substance — column".

**CDPH 6247** carries an owner password (it permits form filling, but pdf-lib cannot write to encrypted files). Its fields are filled online the same way, and the saved PDF is a ZipShift completion record listing every completed field, followed by the signature certificate, to keep with the official form. Writing into the official form would need a decrypted working copy of the source.

## Flow

1. **Fill.** "Fill online & sign" on a form (or "Assemble and fill packet") opens `IntakeFormWorkflow`. It loads the form's manifest (`GET /api/intake-library/forms/:formId/manifest`) and creates or resumes a draft on the case (`POST /api/care-portal/cases/:caseId/intake-forms`). The form is drawn page by page from the manifest. Drafts save on page change, on "Save draft" and a few seconds after typing stops (`PATCH /api/care-portal/intake-forms/:id`, with an optimistic `version`). The server keeps only fields in the manifest with values of the right shape.
2. **Sign.** "Review and sign" (`POST …/submit`) locks the draft and opens a care document of type `intake:<session id>` that needs a `client` and a `staff` signature. The popup takes the client's name, acknowledgement and drawn signature, then the staff member's, through the existing `POST /api/care-portal/documents/:id/signatures`. For intake documents that route also requires a drawn signature and the client before staff. "Reopen to edit" is offered until the first signature lands.
3. **Saved PDF.** When the staff signature completes the document, the server fills the official PDF with pdf-lib: field values, signer names and dates in the form's own signature/date fields, the drawn signature images on the signature lines, then flattens the form and appends a signature certificate page (signers, times, signature hashes, the source PDF's SHA-256, and the 42 CFR Part 2 redisclosure notice on Part 2 forms). It stores the result as a `case_document_file` (status `signed`, linked to the packet form, SHA-256 recorded) with `case_document_file_signatures` rows, and marks the session `completed`. If generation fails, the signatures stay and "Generate the PDF again" calls `POST …/finalize`.
4. **Hand off.** "Hand off" previews (`GET /api/care-portal/cases/:caseId/intake-handoff/preview`) which completed forms may travel with the handoff, then `POST …/intake-handoff` creates and sends the handoff through the same code as `POST /api/staff/cases/:caseId/handoffs` (types, timers, work items, research coding). The documents that go and the ones held back (with the reason) are recorded in `intake_handoff_documents`; the handoff packet (`GET /api/staff/handoffs/:id/packet`) lists the shared ones under `intakeDocuments`.
5. **Packet.** "Assemble and fill packet" assembles the selected forms (unchanged route), then steps through each one in order: fill → sign → next form. When every form is signed, the packet is marked completed and "Hand off" sends them together. Forms the user's role cannot open are skipped.

The case shows each form's state (draft, waiting for signatures, signed PDF saved), its signatures, a download link and the handoff's current state. Every step is in the document audit history.

## What may travel with a handoff (minimum necessary)

`planHandoffDocuments` (shared/intakeForms/core.ts):

- Only forms filled and signed by both client and staff.
- Another agency must have a signed data-sharing agreement (`agencies.dsa_status = 'signed'`), or nothing goes.
- SUD records (residential packet, CalOMS, TB screening, ASAM, adult assessment) go to another agency only after a 42 CFR Part 2 consent form is completed and signed on the case, and carry the redisclosure notice.
- A clinical form (required role is a clinical team) goes only to its own team; to another agency with no team named it stays.
- Withheld forms are listed with the reason, in English and Spanish.

The handoff itself still goes even when every document is held back.

## Privacy

Field values are PHI. They live only in `intake_form_sessions.values_json` and the generated PDF. Audit and case events record ids, counts, hashes and reasons, never values or names typed into the form (a test checks this). Reading a draft is logged as `CASE_FILE_VIEWED` (target type `intake_form`). Clinical forms stay limited to clinical specialists on the owning team on every route. Nothing here is a regulated e-signature: the certificate says it is an in-portal signature record.

## Accessibility and language

The workflow is a modal dialog (bottom sheet on phones) with a focus trap, Escape to close (saving the draft), labelled fields, fieldsets for radio groups, a live save status and an English/Spanish switch for its own text. Form labels come from the official PDFs; the HIPAA release has its own Spanish half.

## Data model

- `intake_form_sessions`: one fill of one form on a case (`draft → awaiting_signatures → signed → completed`), with `values_json`, `version`, the care document, the completed file and the handoff.
- `intake_handoff_documents`: per handoff, each form offered, whether it was shared, and why not.

## Dependency

`pdf-lib` (MIT, pure JavaScript, no native code) fills and flattens the official forms. `jspdf`, already present, can only create new PDFs; it cannot open, fill or flatten an existing AcroForm.
