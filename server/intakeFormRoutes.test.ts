import { createServer, type Server } from "node:http";
import express, { type Request, type Response } from "express";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fillableFields, intakeManifest } from "../shared/intakeForms";
import { isClinicalTeam } from "../shared/permissions";
import { intakeSignatureGuard, isIntakeDocumentType, registerIntakeFormRoutes, type IntakeSession } from "./intakeFormRoutes";
import { testSignaturePng } from "./intakePdfTestSupport";

/**
 * The intake form routes over HTTP with an in-memory stand-in for the
 * handful of tables they touch. Sessions are chosen per request with
 * x-test-user (sud = SUD clinical specialist, peer = non-clinical peer).
 */
type Row = Record<string, any>;
const PHI = "PHI-SENTINEL-Jane-Doe-555-0100";
const CASE = "case-1";
const AGENCY = "agency-a";
const PARTNER = "agency-partner";
const PARTNER_NO_DSA = "agency-partner-no-dsa";
const FORMS: Row[] = [
  { id: "form-caloms", slug: "caloms-admission", title: "CalOMS Treatment Admission", required_role: "sud_specialist", source_file_name: "01_CalOMS_Admission.pdf", storage_url: "/forms/intake/01_CalOMS_Admission.pdf" },
  { id: "form-bhrs", slug: "bhrs-materials-acknowledgment", title: "Beneficiary Materials Acknowledgment", required_role: "intake_specialist", source_file_name: "04_BHRS_Materials_Acknowledgment.pdf", storage_url: "/forms/intake/04_BHRS_Materials_Acknowledgment.pdf" },
  { id: "form-part2", slug: "42-cfr-part-2-provider-consent", title: "42 CFR Part 2 Provider Consent", required_role: "sud_specialist", source_file_name: "42-CFR-Part-II-Provider-Consent-Form_DC_v2_Fillable.pdf", storage_url: "/forms/intake/42-CFR-Part-II-Provider-Consent-Form_DC_v2_Fillable.pdf" },
];

const db = {
  sessions: [] as Row[], careDocs: [] as Row[], signatures: [] as Row[], files: [] as Row[], fileSignatures: [] as Row[], audit: [] as Row[], events: [] as Row[], handoffDocs: [] as Row[], stored: [] as Array<{ key: string; bytes: Buffer }>,
  executed: [] as Array<{ sql: string; params: unknown[] }>,
};
const sessionJoin = (row: Row) => { const form = FORMS.find((item) => item.id === row.packet_form_id)!; return { ...row, slug: form.slug, form_title: form.title, required_role: form.required_role, source_file_name: form.source_file_name, storage_url: form.storage_url }; };

async function query(sql: string, params: any[] = []): Promise<[any, any]> {
  const text = sql.replace(/\s+/g, " ");
  if (text.startsWith("SELECT id, slug, title, required_role, storage_url, source_file_name FROM intake_packet_forms") || text.startsWith("SELECT id, slug, title, required_role FROM intake_packet_forms")) return [FORMS.filter((form) => form.id === params[0]), []];
  if (text.startsWith("SELECT s.*, p.slug, p.title AS form_title, p.required_role, p.source_file_name")) return [db.sessions.filter((row) => row.id === params[0]).map(sessionJoin), []];
  if (text.includes("FROM intake_form_sessions s JOIN intake_packet_forms p ON p.id = s.packet_form_id WHERE s.case_id = ? AND s.packet_form_id = ?")) return [db.sessions.filter((row) => row.case_id === params[0] && row.packet_form_id === params[1] && ["draft", "awaiting_signatures", "signed"].includes(row.status) && (row.packet_id ?? null) === params[2]).map(sessionJoin), []];
  if (text.startsWith("SELECT signer_role, signed_at FROM care_document_signatures")) return [db.signatures.filter((row) => row.document_id === params[0]), []];
  if (text.startsWith("SELECT id FROM care_document_signatures WHERE document_id = ?")) return [db.signatures.filter((row) => row.document_id === params[0]), []];
  if (text.startsWith("SELECT signer_user_id, signer_name")) return [db.signatures.filter((row) => row.document_id === params[0]), []];
  if (text.startsWith("SELECT case_number FROM referral_cases")) return [[{ case_number: "ZS-2026-0001" }], []];
  if (text.startsWith("SELECT sha256 FROM case_document_files")) return [db.files.filter((row) => row.id === params[0]), []];
  if (text.startsWith("SELECT id, dsa_status FROM agencies")) return [params[0] === PARTNER ? [{ id: PARTNER, dsa_status: "signed" }] : params[0] === PARTNER_NO_DSA ? [{ id: PARTNER_NO_DSA, dsa_status: "none" }] : [], []];
  if (text.startsWith("SELECT s.id, s.status, s.completed_file_id, p.slug")) { const ids = params.slice(1); return [db.sessions.filter((row) => row.case_id === params[0] && ids.includes(row.id)).map((row) => { const joined = sessionJoin(row); return { id: row.id, status: row.status, completed_file_id: row.completed_file_id, slug: joined.slug, title: joined.form_title, required_role: joined.required_role }; }), []]; }
  if (text.startsWith("SELECT s.id FROM intake_form_sessions s JOIN intake_packet_forms p ON p.id = s.packet_form_id WHERE s.case_id = ? AND p.slug = ?")) return [db.sessions.filter((row) => row.case_id === params[0] && sessionJoin(row).slug === params[1] && row.status === "completed"), []];
  if (text.includes("FROM intake_handoff_documents d")) return [db.handoffDocs.filter((row) => row.handoff_id === params[0]).map((row) => ({ ...row, title: sessionJoin(db.sessions.find((item) => item.id === row.session_id)!).form_title, sha256: db.files.find((file) => file.id === row.file_id)?.sha256 ?? null })), []];
  return [[], []];
}

async function execute(sql: string, params: any[] = []): Promise<[any, any]> {
  const text = sql.replace(/\s+/g, " ");
  db.executed.push({ sql: text, params });
  let affectedRows = 1;
  if (text.startsWith("INSERT INTO intake_form_sessions")) { const [id, case_id, packet_id, packet_form_id, created_by, created_at, updated_at] = params; db.sessions.push({ id, case_id, packet_id, packet_form_id, status: "draft", values_json: "{}", version: 0, care_document_id: null, completed_file_id: null, handoff_id: null, created_by, created_at, updated_at }); }
  else if (text.startsWith("UPDATE intake_form_sessions SET values_json = ?")) { const [values, , id, version] = params; const row = db.sessions.find((item) => item.id === id && item.status === "draft" && item.version === version); if (row) { row.values_json = values; row.version += 1; } else affectedRows = 0; }
  else if (text.startsWith("INSERT INTO care_coordination_documents")) { const [id, case_id, document_type] = params; db.careDocs.push({ id, case_id, document_type, status: "ready" }); }
  else if (text.startsWith("UPDATE intake_form_sessions SET status = 'awaiting_signatures'")) { const row = db.sessions.find((item) => item.id === params[2]); if (row) { row.status = "awaiting_signatures"; row.care_document_id = params[0]; } }
  else if (text.startsWith("UPDATE intake_form_sessions SET status = 'signed'")) { const row = db.sessions.find((item) => item.id === params[1] && item.status !== "completed"); if (row) row.status = "signed"; }
  else if (text.startsWith("UPDATE intake_form_sessions SET status = 'completed'")) { const row = db.sessions.find((item) => item.id === params[3]); if (row) { row.status = "completed"; row.completed_file_id = params[0]; } }
  else if (text.startsWith("UPDATE intake_form_sessions SET handoff_id = ?")) { const row = db.sessions.find((item) => item.id === params[2]); if (row) row.handoff_id = params[0]; }
  else if (text.startsWith("INSERT INTO case_document_files")) { const [id, case_id, packet_form_id, original_filename, storage_key, , byte_size, sha256] = params; db.files.push({ id, case_id, packet_form_id, original_filename, storage_key, byte_size, sha256 }); }
  else if (text.startsWith("INSERT INTO case_document_file_signatures")) db.fileSignatures.push({ file_id: params[1], signer_role: params[4] });
  else if (text.startsWith("INSERT INTO case_document_audit_events")) db.audit.push({ action: params[5], details: JSON.parse(params[6]), file_id: params[2] });
  else if (text.startsWith("INSERT INTO case_events")) db.events.push({ event_type: params[3], data: params[4], note: params[5] });
  else if (text.startsWith("INSERT INTO intake_handoff_documents")) { const [id, handoff_id, case_id, session_id, file_id, shared, withheld_reason, part2] = params; db.handoffDocs.push({ id, handoff_id, case_id, session_id, file_id, shared, withheld_reason, part2 }); }
  return [{ affectedRows }, []];
}

const USERS: Record<string, IntakeSession> = {
  sud: { user: { id: "user-sud", displayName: "SUD Specialist", role: "staff", specialistRole: "sud_specialist" }, staff: { role: "clinical", agencyId: AGENCY, team: "sud_specialist" } },
  peer: { user: { id: "user-peer", displayName: "Peer Specialist", role: "staff", specialistRole: "peer_support_specialist" }, staff: { role: "peer", agencyId: AGENCY, team: "peer_support_specialist" } },
};
const handoffCalls: Row[] = [];
let server: Server;
let base = "";
let routes: ReturnType<typeof registerIntakeFormRoutes>;

beforeAll(async () => {
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  routes = registerIntakeFormRoutes(app, {
    db: { query, execute },
    now: () => Date.UTC(2026, 11, 13, 20),
    requireCareTeam: async (req: Request, res: Response) => { const user = USERS[String(req.headers["x-test-user"])]; if (!user) res.status(401).json({ error: "Sign in." }); return user ?? null; },
    requireScopedCase: async (_session, res, caseId) => { if (caseId !== CASE) { res.status(404).json({ error: "Case not found." }); return null; } return { id: CASE, agency_id: AGENCY, status: "in_progress" }; },
    clinicalFormAllowed: (session, role) => !isClinicalTeam(role) || session.staff?.team === role,
    isClinicalTeam,
    storagePut: async (key, data) => { db.stored.push({ key, bytes: data }); return { key: `${key}-stored`, url: `/manus-storage/${key}-stored` }; },
    storageGet: async () => testSignaturePng(),
    createStaffHandoff: async (req: Request, res: Response) => { handoffCalls.push(req.body); res.status(201).json({ handoff: { id: `handoff-${handoffCalls.length}`, state: "sent" } }); },
  });
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  base = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => { await new Promise<void>((resolve) => server.close(() => resolve())); });
beforeEach(() => { for (const list of [db.sessions, db.careDocs, db.signatures, db.files, db.fileSignatures, db.audit, db.events, db.handoffDocs, db.stored, db.executed, handoffCalls]) list.length = 0; });

const call = async (user: string, route: string, method = "GET", body?: unknown) => { const response = await fetch(`${base}${route}`, { method, headers: { "content-type": "application/json", "x-test-user": user }, body: body === undefined ? undefined : JSON.stringify(body) }); const text = await response.text(); return { status: response.status, body: text ? JSON.parse(text) : null }; };

/** Signs as the shared care-document route would: record the signature, then run the completion hook. */
async function sign(documentId: string, role: "client" | "staff") {
  db.signatures.push({ document_id: documentId, signer_user_id: "user-sud", signer_name: role === "client" ? `${PHI} client` : "Staff Person", signer_role: role, consent_text: "I reviewed this form and it is accurate.", signature_storage_key: `sig-${role}`, signature_sha256: "c".repeat(64), signed_at: Date.UTC(2026, 11, 13, role === "client" ? 20 : 21) });
  const doc = db.careDocs.find((item) => item.id === documentId)!;
  return role === "staff" ? routes.onCareDocumentSigned(doc.document_type, "user-sud", null) : null;
}

async function completeForm(formId: string) {
  const manifest = intakeManifest(FORMS.find((form) => form.id === formId)!.slug)!;
  const created = await call("sud", `/api/care-portal/cases/${CASE}/intake-forms`, "POST", { packetFormId: formId });
  const id = created.body.session.id;
  const text = fillableFields(manifest).find((field) => field.type === "text")!;
  await call("sud", `/api/care-portal/intake-forms/${id}`, "PATCH", { values: { [text.name]: PHI }, version: 0 });
  const submitted = await call("sud", `/api/care-portal/intake-forms/${id}/submit`, "POST", {});
  await sign(submitted.body.careDocumentId, "client");
  const outcome = await sign(submitted.body.careDocumentId, "staff");
  return { id, outcome };
}

describe("intake form routes", () => {
  it("serves a form's field manifest, and refuses a clinical form outside its team", async () => {
    const ok = await call("sud", "/api/intake-library/forms/form-caloms/manifest");
    expect(ok.status).toBe(200);
    expect(ok.body.manifest.fields.length).toBeGreaterThan(20);
    expect(ok.body.form.storageUrl).toBe("/forms/intake/01_CalOMS_Admission.pdf");
    const refused = await call("peer", "/api/intake-library/forms/form-caloms/manifest");
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe("clinical_forms_restricted");
  });

  it("creates a draft, resumes it, saves only known fields, and rejects a stale save", async () => {
    const created = await call("sud", `/api/care-portal/cases/${CASE}/intake-forms`, "POST", { packetFormId: "form-caloms" });
    expect(created.status).toBe(201);
    const resumed = await call("sud", `/api/care-portal/cases/${CASE}/intake-forms`, "POST", { packetFormId: "form-caloms" });
    expect(resumed.body).toMatchObject({ resumed: true, session: { id: created.body.session.id } });
    const id = created.body.session.id;
    const manifest = intakeManifest("caloms-admission")!;
    const text = fillableFields(manifest).find((field) => field.type === "text")!;
    const saved = await call("sud", `/api/care-portal/intake-forms/${id}`, "PATCH", { values: { [text.name]: PHI, not_a_field: "x" }, version: 0 });
    expect(saved.body).toMatchObject({ version: 1, filledFields: 1, rejected: ["not_a_field"] });
    expect((await call("sud", `/api/care-portal/intake-forms/${id}`, "PATCH", { values: {}, version: 0 })).status).toBe(409);
    const read = await call("sud", `/api/care-portal/intake-forms/${id}`);
    expect(read.body.values).toEqual({ [text.name]: PHI });
  });

  it("never writes field values or signer names into audit or case events", async () => {
    await completeForm("form-caloms");
    const trail = JSON.stringify([db.audit, db.events]);
    expect(db.audit.map((entry) => entry.action)).toEqual(expect.arrayContaining(["INTAKE_FORM_STARTED", "INTAKE_FORM_DRAFT_SAVED", "INTAKE_FORM_SUBMITTED_FOR_SIGNATURE", "PDF_GENERATED_FROM_FORM"]));
    expect(trail).not.toContain(PHI);
  });

  it("goes out for client-then-staff signatures and then saves the filled official PDF to the case", async () => {
    const { id, outcome } = await completeForm("form-caloms");
    expect(outcome).toMatchObject({ ok: true });
    const session = db.sessions.find((row) => row.id === id)!;
    expect(session.status).toBe("completed");
    const file = db.files.find((row) => row.id === session.completed_file_id)!;
    expect(file).toMatchObject({ case_id: CASE, packet_form_id: "form-caloms" });
    expect(db.fileSignatures.filter((row) => row.file_id === file.id).map((row) => row.signer_role)).toEqual(["client", "staff"]);
    const pdf = await PDFDocument.load(db.stored[0].bytes);
    expect(pdf.getPageCount()).toBe(3);
    expect(db.careDocs[0].document_type).toBe(`intake:${id}`);
    expect(isIntakeDocumentType(db.careDocs[0].document_type)).toBe(true);
    // A completed form cannot be edited.
    expect((await call("sud", `/api/care-portal/intake-forms/${id}`, "PATCH", { values: {} })).status).toBe(409);
  });

  it("requires a drawn signature and the client before staff", () => {
    expect(intakeSignatureGuard({ signerRole: "client", signedRoles: [], hasCanvas: true })).toBeNull();
    expect(intakeSignatureGuard({ signerRole: "staff", signedRoles: [], hasCanvas: true })).toMatch(/client signs first/);
    expect(intakeSignatureGuard({ signerRole: "staff", signedRoles: ["client"], hasCanvas: false })).toMatch(/Draw/);
    expect(intakeSignatureGuard({ signerRole: "staff", signedRoles: ["client"], hasCanvas: true })).toBeNull();
  });

  it("hands off through the handoff route, holding back Part 2 records until a Part 2 consent is signed", async () => {
    const caloms = await completeForm("form-caloms");
    const bhrs = await completeForm("form-bhrs");
    const preview = await call("sud", `/api/care-portal/cases/${CASE}/intake-handoff/preview?sessionIds=${caloms.id},${bhrs.id}&toAgencyId=${PARTNER}&toTeam=sud_specialist`);
    expect(preview.status).toBe(200);
    expect(Object.fromEntries(preview.body.plan.map((item: Row) => [item.sessionId, item.withheldReason]))).toEqual({ [caloms.id]: "part2_consent_required", [bhrs.id]: null });

    const sent = await call("sud", `/api/care-portal/cases/${CASE}/intake-handoff`, "POST", { sessionIds: [caloms.id, bhrs.id], handoff: { type: "warm", toAgencyId: PARTNER, toTeam: "sud_specialist" } });
    expect(sent.status).toBe(201);
    expect(handoffCalls[0]).toMatchObject({ type: "warm", toAgencyId: PARTNER, toTeam: "sud_specialist", send: true });
    expect(db.handoffDocs.map((row) => [row.session_id, row.shared, row.withheld_reason])).toEqual([[caloms.id, false, "part2_consent_required"], [bhrs.id, true, null]]);
    expect(db.sessions.find((row) => row.id === bhrs.id)!.handoff_id).toBe("handoff-1");
    expect(db.audit.find((entry) => entry.action === "INTAKE_HANDOFF_CREATED")!.details).toMatchObject({ shared: 1, withheld: 1, withheldReasons: { part2_consent_required: 1 } });
    const packet = await routes.handoffIntakeDocuments("handoff-1");
    expect(packet).toMatchObject({ withheldCount: 1, part2Notice: null, documents: [{ title: "Beneficiary Materials Acknowledgment" }] });

    // With a signed Part 2 consent on the case, the SUD record may go (with the redisclosure notice).
    await completeForm("form-part2");
    const after = await call("sud", `/api/care-portal/cases/${CASE}/intake-handoff/preview?sessionIds=${caloms.id}&toAgencyId=${PARTNER}&toTeam=sud_specialist`);
    expect(after.body.plan[0]).toMatchObject({ shared: true, part2: true });
    expect(after.body.part2Notice).toMatch(/42 CFR Part 2/);
  });

  it("keeps everything back from an agency with no data-sharing agreement, and refuses unfinished forms", async () => {
    const bhrs = await completeForm("form-bhrs");
    const preview = await call("sud", `/api/care-portal/cases/${CASE}/intake-handoff/preview?sessionIds=${bhrs.id}&toAgencyId=${PARTNER_NO_DSA}`);
    expect(preview.body.plan[0].withheldReason).toBe("no_data_sharing_agreement");
    const draft = await call("sud", `/api/care-portal/cases/${CASE}/intake-forms`, "POST", { packetFormId: "form-caloms" });
    const refused = await call("sud", `/api/care-portal/cases/${CASE}/intake-handoff`, "POST", { sessionIds: [draft.body.session.id], handoff: { type: "warm" } });
    expect(refused.status).toBe(409);
    expect(handoffCalls).toHaveLength(0);
  });
});
