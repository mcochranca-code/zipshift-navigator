import { randomUUID } from "node:crypto";
import type { Express, Request, Response } from "express";
import { HANDOFF_STATE_LABELS, isHandoffState } from "../shared/handoffs";
import {
  PART2_CONSENT_SLUG,
  PART2_FORM_SLUGS,
  PART2_REDISCLOSURE_NOTICE,
  WITHHELD_REASON_TEXT,
  filledCount,
  intakeManifest,
  planHandoffDocuments,
  sanitizeIntakeValues,
  type HandoffCandidate,
  type IntakeFieldValues,
} from "../shared/intakeForms";
import { fillIntakePdf, readBlankForm, type IntakeSigner } from "./intakePdf";

/**
 * Fillable intake forms on a case (docs/intake-pdf-flow.md):
 * draft → awaiting_signatures (client, then staff, through the existing care
 * document signature route) → completed (official PDF filled, flattened and
 * stored as a case_document_file) → handed off through the handoff state machine.
 *
 * PHI: field values live only in intake_form_sessions.values_json and in the
 * generated PDF. Audit events and case events carry ids, counts and hashes.
 */

type Row = Record<string, any>;
type Db = { query: (sql: string, params?: any[]) => Promise<[any, any]>; execute: (sql: string, params?: any[]) => Promise<[any, any]> };
export type IntakeSession = { user: { id: string; displayName: string; role: string; specialistRole?: string | null }; staff?: { role: string; agencyId: string; team: string | null } | null };

export type IntakeRouteDeps<S extends IntakeSession = IntakeSession> = {
  db: Db;
  now: () => number;
  requireCareTeam: (req: Request, res: Response) => Promise<S | null>;
  requireScopedCase: (session: S, res: Response, caseId: string, capability: any, notFound?: string) => Promise<Row | null>;
  clinicalFormAllowed: (session: S, requiredRole: unknown) => boolean;
  isClinicalTeam: (team: unknown) => boolean;
  storagePut: (key: string, data: Buffer, contentType?: string) => Promise<{ key: string; url: string }>;
  storageGet: (key: string) => Promise<Uint8Array>;
  /** The existing POST /api/staff/cases/:caseId/handoffs handler. */
  createStaffHandoff: (req: Request, res: Response) => Promise<unknown>;
  /** Fetches a blank form from the deployed site when it is not on disk. */
  fetchBlankForm?: (req: Request | null, fileName: string) => Promise<Uint8Array | null>;
};

export const INTAKE_DOCUMENT_PREFIX = "intake:";
export const CLINICAL_FORM_FORBIDDEN = "Clinical forms are limited to clinical specialists on the owning team.";
const ACTIVE_CASE = ["new", "in_progress", "pending"];
const SAFE_ID = /^[A-Za-z0-9-]{1,64}$/;

export function isIntakeDocumentType(documentType: unknown) {
  return typeof documentType === "string" && documentType.startsWith(INTAKE_DOCUMENT_PREFIX);
}

/**
 * Extra rules the shared care-document signature route applies to intake
 * forms: a drawn signature is required, and the client signs before staff.
 */
export function intakeSignatureGuard(input: { signerRole: string; signedRoles: string[]; hasCanvas: boolean }): string | null {
  if (!input.hasCanvas) return "Draw the signature in the signature box before submitting.";
  if (input.signerRole === "staff" && !input.signedRoles.includes("client")) return "The client signs first; then staff signs.";
  return null;
}

function parseValues(raw: unknown): IntakeFieldValues {
  if (typeof raw !== "string") return {};
  try { const parsed = JSON.parse(raw); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}; } catch { return {}; }
}

/** Captures what a handler sends so another route can call it and continue. */
function captureResponse(original: Response) {
  const captured: { status: number; body: any } = { status: 200, body: null };
  const proxy: any = {
    locals: original.locals,
    status(code: number) { captured.status = code; return proxy; },
    json(body: unknown) { captured.body = body; return proxy; },
    setHeader() { return proxy; },
    send(body: unknown) { captured.body = body; return proxy; },
  };
  return { res: proxy as Response, captured };
}

export function registerIntakeFormRoutes<S extends IntakeSession>(app: Express, deps: IntakeRouteDeps<S>) {
  const { db, now } = deps;

  const audit = async (caseId: string, actorUserId: string, action: string, details: Record<string, unknown>, ids: { fileId?: string | null; packetId?: string | null } = {}) => {
    await db.execute("INSERT INTO case_document_audit_events (id, case_id, file_id, packet_id, actor_user_id, action, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [randomUUID(), caseId, ids.fileId ?? null, ids.packetId ?? null, actorUserId, action, JSON.stringify(details), now()]);
  };
  const caseEvent = async (caseId: string, actorUserId: string, eventType: string, data: Record<string, unknown>, note: string) => {
    await db.execute("INSERT INTO case_events (id, case_id, actor_user_id, event_type, event_data_json, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [randomUUID(), caseId, actorUserId, eventType, JSON.stringify(data), note, now()]);
  };

  const loadSession = async (sessionId: string) => {
    if (!SAFE_ID.test(sessionId)) return null;
    const [rows] = await db.query("SELECT s.*, p.slug, p.title AS form_title, p.required_role, p.source_file_name, p.storage_url FROM intake_form_sessions s JOIN intake_packet_forms p ON p.id = s.packet_form_id WHERE s.id = ? LIMIT 1", [sessionId]);
    return (rows as Row[])[0] ?? null;
  };

  /** Loads a session the caller may reach (case scope + clinical role), or answers 404/403. */
  const requireIntakeSession = async (req: Request, res: Response, capability: "case.view" | "case.update") => {
    const session = await deps.requireCareTeam(req, res);
    if (!session) return null;
    const row = await loadSession(String(req.params.sessionId));
    if (!row) { res.status(404).json({ error: "Intake form not found." }); return null; }
    if (!(await deps.requireScopedCase(session, res, String(row.case_id), capability, "Intake form not found."))) return null;
    if (!deps.clinicalFormAllowed(session, row.required_role)) { res.status(403).json({ error: CLINICAL_FORM_FORBIDDEN, code: "clinical_forms_restricted" }); return null; }
    return { session, row };
  };

  const presentSession = (row: Row, values?: IntakeFieldValues) => ({
    id: row.id,
    caseId: row.case_id,
    packetId: row.packet_id ?? null,
    packetFormId: row.packet_form_id,
    formSlug: row.slug,
    title: row.form_title,
    requiredRole: row.required_role ?? null,
    status: row.status,
    version: Number(row.version ?? 0),
    filledFields: filledCount(values ?? parseValues(row.values_json)),
    careDocumentId: row.care_document_id ?? null,
    completedFileId: row.completed_file_id ?? null,
    handoffId: row.handoff_id ?? null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    completedAt: row.completed_at ? Number(row.completed_at) : null,
  });

  // ---- Manifest -------------------------------------------------------------
  app.get("/api/intake-library/forms/:formId/manifest", async (req, res) => {
    const session = await deps.requireCareTeam(req, res); if (!session) return;
    const [rows] = await db.query("SELECT id, slug, title, required_role, storage_url, source_file_name FROM intake_packet_forms WHERE id = ? AND active = TRUE LIMIT 1", [req.params.formId]);
    const form = (rows as Row[])[0];
    if (!form) return res.status(404).json({ error: "Intake form not found." });
    if (!deps.clinicalFormAllowed(session, form.required_role)) return res.status(403).json({ error: CLINICAL_FORM_FORBIDDEN, code: "clinical_forms_restricted" });
    const manifest = intakeManifest(form.slug);
    if (!manifest) return res.status(404).json({ error: "This form has no fillable field map yet. Use the PDF upload instead." });
    res.json({ form: { id: form.id, slug: form.slug, title: form.title, requiredRole: form.required_role ?? null, storageUrl: form.storage_url }, manifest });
  });

  // ---- Sessions on a case ----------------------------------------------------
  app.get("/api/care-portal/cases/:caseId/intake-forms", async (req, res) => {
    const session = await deps.requireCareTeam(req, res); if (!session) return;
    if (!(await deps.requireScopedCase(session, res, req.params.caseId, "case.view"))) return;
    const [rows] = await db.query(
      `SELECT s.*, p.slug, p.title AS form_title, p.required_role, h.state AS handoff_state, a.name AS handoff_to_agency
       FROM intake_form_sessions s JOIN intake_packet_forms p ON p.id = s.packet_form_id
       LEFT JOIN handoffs h ON h.id = s.handoff_id LEFT JOIN agencies a ON a.id = h.to_agency_id
       WHERE s.case_id = ? AND s.status <> 'void' ORDER BY s.updated_at DESC LIMIT 200`,
      [req.params.caseId]
    );
    const [signatureRows] = await db.query(
      `SELECT d.id AS document_id, s.signer_role, s.signed_at FROM care_document_signatures s JOIN care_coordination_documents d ON d.id = s.document_id WHERE d.case_id = ? AND d.document_type LIKE 'intake:%'`,
      [req.params.caseId]
    );
    const [packetRows] = await db.query(
      `SELECT k.id, k.title, k.status, k.created_at, i.packet_form_id, i.sort_order, p.title AS form_title, p.slug, p.required_role FROM intake_packets k JOIN intake_packet_items i ON i.packet_id = k.id JOIN intake_packet_forms p ON p.id = i.packet_form_id WHERE k.case_id = ? ORDER BY k.created_at DESC, i.sort_order ASC`,
      [req.params.caseId]
    );
    const signatures = signatureRows as Row[];
    const sessions = (rows as Row[]).map((row) => ({
      ...presentSession(row),
      restricted: !deps.clinicalFormAllowed(session, row.required_role),
      signatures: signatures.filter((signature) => signature.document_id === row.care_document_id).map((signature) => ({ role: String(signature.signer_role), signedAt: Number(signature.signed_at) })),
      handoff: row.handoff_id ? { id: row.handoff_id, state: row.handoff_state ?? null, stateLabel: isHandoffState(row.handoff_state) ? HANDOFF_STATE_LABELS[row.handoff_state] : null, toAgencyName: row.handoff_to_agency ?? null } : null,
    }));
    const packets = new Map<string, { id: string; title: string; status: string; createdAt: number; items: Array<{ packetFormId: string; title: string; slug: string; sortOrder: number; restricted: boolean; sessionId: string | null; status: string }> }>();
    for (const row of packetRows as Row[]) {
      if (!packets.has(row.id)) packets.set(row.id, { id: row.id, title: row.title, status: row.status, createdAt: Number(row.created_at), items: [] });
      const match = sessions.find((item) => item.packetId === row.id && item.packetFormId === row.packet_form_id);
      packets.get(row.id)!.items.push({ packetFormId: row.packet_form_id, title: row.form_title, slug: row.slug, sortOrder: Number(row.sort_order), restricted: !deps.clinicalFormAllowed(session, row.required_role), sessionId: match?.id ?? null, status: match?.status ?? "not_started" });
    }
    res.json({ sessions, packets: Array.from(packets.values()) });
  });

  app.post("/api/care-portal/cases/:caseId/intake-forms", async (req, res) => {
    const session = await deps.requireCareTeam(req, res); if (!session) return;
    const body = (req.body && typeof req.body === "object" ? req.body : {}) as { packetFormId?: unknown; packetId?: unknown };
    if (typeof body.packetFormId !== "string" || !SAFE_ID.test(body.packetFormId) || (body.packetId !== undefined && body.packetId !== null && (typeof body.packetId !== "string" || !SAFE_ID.test(body.packetId)))) return res.status(400).json({ error: "Choose an intake form." });
    const scopedCase = await deps.requireScopedCase(session, res, req.params.caseId, "case.update", "Active client case not found."); if (!scopedCase) return;
    if (!ACTIVE_CASE.includes(String(scopedCase.status))) return res.status(404).json({ error: "Active client case not found." });
    const [forms] = await db.query("SELECT id, slug, title, required_role FROM intake_packet_forms WHERE id = ? AND active = TRUE LIMIT 1", [body.packetFormId]);
    const form = (forms as Row[])[0];
    if (!form) return res.status(400).json({ error: "Selected packet form is unavailable." });
    if (!deps.clinicalFormAllowed(session, form.required_role)) return res.status(403).json({ error: CLINICAL_FORM_FORBIDDEN, code: "clinical_forms_restricted" });
    if (!intakeManifest(form.slug)) return res.status(400).json({ error: "This form has no fillable field map yet. Use the PDF upload instead." });
    const packetId = typeof body.packetId === "string" ? body.packetId : null;
    if (packetId) {
      const [items] = await db.query("SELECT i.id FROM intake_packet_items i JOIN intake_packets k ON k.id = i.packet_id WHERE k.id = ? AND k.case_id = ? AND i.packet_form_id = ? LIMIT 1", [packetId, req.params.caseId, form.id]);
      if (!(items as Row[])[0]) return res.status(400).json({ error: "That form is not in this case's packet." });
    }
    const [open] = await db.query(
      "SELECT s.*, p.slug, p.title AS form_title, p.required_role FROM intake_form_sessions s JOIN intake_packet_forms p ON p.id = s.packet_form_id WHERE s.case_id = ? AND s.packet_form_id = ? AND s.status IN ('draft', 'awaiting_signatures', 'signed') AND ((? IS NULL AND s.packet_id IS NULL) OR s.packet_id = ?) ORDER BY s.created_at DESC LIMIT 1",
      [req.params.caseId, form.id, packetId, packetId]
    );
    if ((open as Row[])[0]) return res.json({ session: presentSession((open as Row[])[0]), resumed: true });
    const id = randomUUID(); const timestamp = now();
    await db.execute("INSERT INTO intake_form_sessions (id, case_id, packet_id, packet_form_id, status, values_json, version, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'draft', '{}', 0, ?, ?, ?)", [id, req.params.caseId, packetId, form.id, session.user.id, timestamp, timestamp]);
    await audit(req.params.caseId, session.user.id, "INTAKE_FORM_STARTED", { sessionId: id, packetFormId: form.id }, { packetId });
    const created = await loadSession(id);
    res.status(201).json({ session: presentSession(created ?? { id, case_id: req.params.caseId, packet_id: packetId, packet_form_id: form.id, slug: form.slug, form_title: form.title, required_role: form.required_role, status: "draft", version: 0, values_json: "{}", created_at: timestamp, updated_at: timestamp }), resumed: false });
  });

  app.get("/api/care-portal/intake-forms/:sessionId", async (req, res) => {
    const found = await requireIntakeSession(req, res, "case.view"); if (!found) return;
    const values = parseValues(found.row.values_json);
    const [signatureRows] = found.row.care_document_id ? await db.query("SELECT signer_role, signed_at FROM care_document_signatures WHERE document_id = ? ORDER BY signed_at ASC", [found.row.care_document_id]) : [[]];
    res.locals.auditTargetId = found.row.id;
    res.json({ session: { ...presentSession(found.row, values), signatures: (signatureRows as Row[]).map((row) => ({ role: String(row.signer_role), signedAt: Number(row.signed_at) })) }, values });
  });

  app.patch("/api/care-portal/intake-forms/:sessionId", async (req, res) => {
    const found = await requireIntakeSession(req, res, "case.update"); if (!found) return;
    const { session, row } = found;
    if (row.status !== "draft") return res.status(409).json({ error: "This form is out for signature. Reopen it to make changes.", code: "not_draft" });
    const manifest = intakeManifest(row.slug);
    if (!manifest) return res.status(400).json({ error: "This form has no fillable field map." });
    const body = (req.body && typeof req.body === "object" ? req.body : {}) as { values?: unknown; version?: unknown };
    if (body.version !== undefined && Number(body.version) !== Number(row.version)) return res.status(409).json({ error: "Someone else saved this form since you opened it. Reload to see their changes.", code: "stale_draft", version: Number(row.version) });
    const { values, rejected } = sanitizeIntakeValues(manifest, body.values);
    const timestamp = now();
    const [result] = await db.execute("UPDATE intake_form_sessions SET values_json = ?, version = version + 1, updated_at = ? WHERE id = ? AND status = 'draft' AND version = ?", [JSON.stringify(values), timestamp, row.id, Number(row.version)]);
    if (!(result as Row)?.affectedRows) return res.status(409).json({ error: "Someone else saved this form since you opened it. Reload to see their changes.", code: "stale_draft" });
    await audit(row.case_id, session.user.id, "INTAKE_FORM_DRAFT_SAVED", { sessionId: row.id, filledFields: filledCount(values), rejectedFields: rejected.length }, { packetId: row.packet_id });
    res.json({ success: true, version: Number(row.version) + 1, filledFields: filledCount(values), rejected });
  });

  app.post("/api/care-portal/intake-forms/:sessionId/submit", async (req, res) => {
    const found = await requireIntakeSession(req, res, "case.update"); if (!found) return;
    const { session, row } = found;
    if (row.status === "awaiting_signatures" && row.care_document_id) return res.json({ careDocumentId: row.care_document_id, status: row.status });
    if (row.status !== "draft") return res.status(409).json({ error: "Only a draft can go out for signature.", code: "not_draft" });
    const values = parseValues(row.values_json);
    if (filledCount(values) === 0) return res.status(400).json({ error: "Fill at least one field before signing." });
    const documentId = randomUUID(); const timestamp = now();
    await db.execute(
      "INSERT INTO care_coordination_documents (id, case_id, document_type, title, status, required_role, required_signer_roles_json, body_json, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'ready', ?, ?, ?, ?, ?, ?)",
      [documentId, row.case_id, `${INTAKE_DOCUMENT_PREFIX}${row.id}`, String(row.form_title).slice(0, 180), row.required_role ?? null, JSON.stringify(["client", "staff"]), JSON.stringify({ kind: "intake_form", intakeFormSessionId: row.id, packetFormId: row.packet_form_id, formSlug: row.slug }), session.user.id, timestamp, timestamp]
    );
    await db.execute("UPDATE intake_form_sessions SET status = 'awaiting_signatures', care_document_id = ?, updated_at = ? WHERE id = ? AND status = 'draft'", [documentId, timestamp, row.id]);
    await audit(row.case_id, session.user.id, "INTAKE_FORM_SUBMITTED_FOR_SIGNATURE", { sessionId: row.id, careDocumentId: documentId, filledFields: filledCount(values) }, { packetId: row.packet_id });
    await caseEvent(row.case_id, session.user.id, "CARE_DOCUMENT_CREATED", { documentId, documentType: "intake_form", requiredSignerRoles: ["client", "staff"] }, `Intake form ready for signatures (${session.user.displayName}).`);
    res.status(201).json({ careDocumentId: documentId, status: "awaiting_signatures" });
  });

  app.post("/api/care-portal/intake-forms/:sessionId/reopen", async (req, res) => {
    const found = await requireIntakeSession(req, res, "case.update"); if (!found) return;
    const { session, row } = found;
    if (row.status !== "awaiting_signatures") return res.status(409).json({ error: "Only a form waiting for signatures can be reopened." });
    if (row.care_document_id) {
      const [signed] = await db.query("SELECT id FROM care_document_signatures WHERE document_id = ? LIMIT 1", [row.care_document_id]);
      if ((signed as Row[])[0]) return res.status(409).json({ error: "A signature is already recorded. Void this form and start a new one to change it.", code: "already_signed" });
      await db.execute("UPDATE care_coordination_documents SET status = 'void', updated_at = ? WHERE id = ?", [now(), row.care_document_id]);
    }
    await db.execute("UPDATE intake_form_sessions SET status = 'draft', care_document_id = NULL, updated_at = ? WHERE id = ?", [now(), row.id]);
    await audit(row.case_id, session.user.id, "INTAKE_FORM_REOPENED", { sessionId: row.id }, { packetId: row.packet_id });
    res.json({ success: true, status: "draft" });
  });

  app.post("/api/care-portal/intake-forms/:sessionId/finalize", async (req, res) => {
    const found = await requireIntakeSession(req, res, "case.update"); if (!found) return;
    const outcome = await finalizeIntakeForm(found.row.id, found.session.user.id, req);
    res.status(outcome.ok ? 200 : outcome.status).json(outcome.ok ? { fileId: outcome.fileId, sha256: outcome.sha256, status: "completed" } : { error: outcome.error, code: outcome.code });
  });

  // ---- Completion: fill the official PDF ------------------------------------
  type FinalizeOutcome = { ok: true; fileId: string; sha256: string } | { ok: false; status: number; error: string; code: string };
  async function finalizeIntakeForm(sessionId: string, actorUserId: string, req: Request | null): Promise<FinalizeOutcome> {
    const row = await loadSession(sessionId);
    if (!row) return { ok: false, status: 404, error: "Intake form not found.", code: "not_found" };
    if (row.status === "completed" && row.completed_file_id) {
      const [files] = await db.query("SELECT sha256 FROM case_document_files WHERE id = ? LIMIT 1", [row.completed_file_id]);
      return { ok: true, fileId: row.completed_file_id, sha256: String((files as Row[])[0]?.sha256 ?? "") };
    }
    if (!row.care_document_id) return { ok: false, status: 409, error: "Collect the client and staff signatures first.", code: "not_signed" };
    const [signatureRows] = await db.query("SELECT signer_user_id, signer_name, signer_role, consent_text, signature_storage_key, signature_sha256, signed_at FROM care_document_signatures WHERE document_id = ? ORDER BY signed_at ASC", [row.care_document_id]);
    const signatures = signatureRows as Row[];
    if (!["client", "staff"].every((role) => signatures.some((signature) => signature.signer_role === role))) return { ok: false, status: 409, error: "Collect the client and staff signatures first.", code: "not_signed" };
    const manifest = intakeManifest(row.slug);
    if (!manifest) return { ok: false, status: 400, error: "This form has no fillable field map.", code: "no_manifest" };
    try {
      const blank = readBlankForm(String(row.source_file_name)) ?? (deps.fetchBlankForm ? await deps.fetchBlankForm(req, String(row.source_file_name)) : null);
      if (!blank) throw new Error("blank_form_unavailable");
      const signers: IntakeSigner[] = [];
      for (const role of ["client", "staff"] as const) {
        const signature = signatures.find((candidate) => candidate.signer_role === role)!;
        const png = signature.signature_storage_key ? await deps.storageGet(String(signature.signature_storage_key)) : null;
        signers.push({ role, name: String(signature.signer_name), signedAt: Number(signature.signed_at), png, signatureSha256: signature.signature_sha256 ?? null, acknowledgement: String(signature.consent_text ?? "") });
      }
      const [caseRows] = await db.query("SELECT case_number FROM referral_cases WHERE id = ? LIMIT 1", [row.case_id]);
      const caseReference = String((caseRows as Row[])[0]?.case_number ?? row.case_id);
      const generatedAt = now();
      const filled = await fillIntakePdf({ manifest, title: String(row.form_title), blank, values: parseValues(row.values_json), signers, caseReference, generatedAt });
      const fileName = `${row.slug}-completed-${caseReference}.pdf`.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 200);
      const stored = await deps.storagePut(`case-documents/${row.case_id}/${fileName}`, Buffer.from(filled.bytes), "application/pdf");
      const fileId = randomUUID();
      await db.execute("INSERT INTO case_document_files (id, case_id, packet_form_id, original_filename, storage_key, storage_url, mime_type, byte_size, sha256, status, uploaded_by, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, 'application/pdf', ?, ?, 'signed', ?, ?)", [fileId, row.case_id, row.packet_form_id, fileName, stored.key, stored.url, filled.bytes.length, filled.sha256, actorUserId, generatedAt]);
      for (const signature of signatures) {
        await db.execute("INSERT INTO case_document_file_signatures (id, file_id, signer_user_id, signer_name, signer_role, acknowledgement, signature_method, signature_storage_key, signature_storage_url, signature_sha256, signed_at) VALUES (?, ?, ?, ?, ?, ?, 'canvas_and_typed_acknowledgement', ?, ?, ?, ?)", [randomUUID(), fileId, signature.signer_user_id ?? null, String(signature.signer_name).slice(0, 120), String(signature.signer_role).slice(0, 60), String(signature.consent_text ?? "").slice(0, 4000), signature.signature_storage_key ?? null, signature.signature_storage_key ? `/manus-storage/${signature.signature_storage_key}` : null, signature.signature_sha256 ?? null, Number(signature.signed_at)]);
      }
      await db.execute("UPDATE intake_form_sessions SET status = 'completed', completed_file_id = ?, completed_at = ?, updated_at = ? WHERE id = ?", [fileId, generatedAt, generatedAt, row.id]);
      await audit(row.case_id, actorUserId, "PDF_GENERATED_FROM_FORM", { sessionId: row.id, packetFormId: row.packet_form_id, sha256: filled.sha256, byteSize: filled.bytes.length, filledFields: filled.filledFields, skippedFields: filled.skippedFields.length, stampedSignatureSlots: filled.stampedSlots, fillStrategy: manifest.fillStrategy }, { fileId, packetId: row.packet_id });
      await caseEvent(row.case_id, actorUserId, "INTAKE_FORM_COMPLETED", { sessionId: row.id, fileId, sha256: filled.sha256 }, "Intake form filled, signed by client and staff, and saved as a PDF.");
      if (row.packet_id) {
        const [items] = await db.query("SELECT i.packet_form_id, (SELECT COUNT(*) FROM intake_form_sessions s WHERE s.packet_id = i.packet_id AND s.packet_form_id = i.packet_form_id AND s.status = 'completed') AS done FROM intake_packet_items i WHERE i.packet_id = ?", [row.packet_id]);
        const list = items as Row[];
        if (list.length && list.every((item) => Number(item.done) > 0)) {
          await db.execute("UPDATE intake_packets SET status = 'completed', updated_at = ? WHERE id = ?", [generatedAt, row.packet_id]);
          await audit(row.case_id, actorUserId, "PACKET_COMPLETED", { forms: list.length }, { packetId: row.packet_id });
        }
      }
      return { ok: true, fileId, sha256: filled.sha256 };
    } catch (error) {
      // Never include values: the message is a fixed code or pdf-lib's structural error.
      const code = error instanceof Error && error.message === "blank_form_unavailable" ? "blank_form_unavailable" : "generation_failed";
      await db.execute("UPDATE intake_form_sessions SET status = 'signed', updated_at = ? WHERE id = ? AND status <> 'completed'", [now(), row.id]);
      await audit(row.case_id, actorUserId, "PDF_GENERATION_FAILED", { sessionId: row.id, code });
      return { ok: false, status: 503, error: "Signatures are saved, but the completed PDF could not be generated. Try “Generate PDF” again.", code };
    }
  }

  // ---- Handoff ---------------------------------------------------------------
  const handoffPlan = async (session: S, caseId: string, caseAgencyId: string, input: { sessionIds: string[]; toAgencyId: string | null; toTeam: string | null }) => {
    const ids = input.sessionIds.filter((id) => SAFE_ID.test(id)).slice(0, 25);
    if (!ids.length) return { error: "Choose at least one completed form." } as const;
    const [rows] = await db.query(`SELECT s.id, s.status, s.completed_file_id, p.slug, p.title, p.required_role FROM intake_form_sessions s JOIN intake_packet_forms p ON p.id = s.packet_form_id WHERE s.case_id = ? AND s.id IN (${ids.map(() => "?").join(",")})`, [caseId, ...ids]);
    const found = rows as Row[];
    if (found.length !== ids.length) return { error: "One or more forms are not on this case." } as const;
    if (found.some((row) => !deps.clinicalFormAllowed(session, row.required_role))) return { error: CLINICAL_FORM_FORBIDDEN, code: "clinical_forms_restricted", status: 403 } as const;
    const sameAgency = !input.toAgencyId || input.toAgencyId === caseAgencyId;
    let dataSharingAgreement = sameAgency;
    if (!sameAgency) {
      const [agencies] = await db.query("SELECT id, dsa_status FROM agencies WHERE id = ? AND is_active = TRUE LIMIT 1", [input.toAgencyId]);
      const agency = (agencies as Row[])[0];
      if (!agency) return { error: "Choose an active receiving agency." } as const;
      dataSharingAgreement = String(agency.dsa_status) === "signed";
    }
    const [consents] = await db.query("SELECT s.id FROM intake_form_sessions s JOIN intake_packet_forms p ON p.id = s.packet_form_id WHERE s.case_id = ? AND p.slug = ? AND s.status = 'completed' LIMIT 1", [caseId, PART2_CONSENT_SLUG]);
    const candidates: HandoffCandidate[] = found.map((row) => ({ sessionId: row.id, slug: row.slug, title: row.title, requiredRole: row.required_role ?? null, clinical: deps.isClinicalTeam(row.required_role), completed: row.status === "completed" && Boolean(row.completed_file_id) }));
    const plan = planHandoffDocuments(candidates, { sameAgency, toTeam: input.toTeam, dataSharingAgreement }, { part2ConsentSigned: Boolean((consents as Row[])[0]) });
    const files = new Map(found.map((row) => [row.id, row.completed_file_id ?? null]));
    return { plan: plan.map((item) => ({ ...item, fileId: item.shared ? files.get(item.sessionId) ?? null : null, withheldText: item.withheldReason ? WITHHELD_REASON_TEXT[item.withheldReason] : null })), sameAgency, dataSharingAgreement, part2Notice: plan.some((item) => item.shared && item.part2) ? PART2_REDISCLOSURE_NOTICE : null };
  };

  const readHandoffInput = (source: Record<string, unknown>) => ({
    sessionIds: Array.isArray(source.sessionIds) ? source.sessionIds.filter((id): id is string => typeof id === "string") : typeof source.sessionIds === "string" ? source.sessionIds.split(",") : [],
    toAgencyId: typeof source.toAgencyId === "string" && source.toAgencyId ? source.toAgencyId : null,
    toTeam: typeof source.toTeam === "string" && source.toTeam ? source.toTeam : null,
  });

  app.get("/api/care-portal/cases/:caseId/intake-handoff/preview", async (req, res) => {
    const session = await deps.requireCareTeam(req, res); if (!session) return;
    const scopedCase = await deps.requireScopedCase(session, res, req.params.caseId, "handoff.create", "Case not found."); if (!scopedCase) return;
    const result = await handoffPlan(session, req.params.caseId, String(scopedCase.agency_id ?? ""), readHandoffInput(req.query as Record<string, unknown>));
    if ("error" in result) return res.status((result as any).status ?? 400).json({ error: result.error, code: (result as any).code });
    res.json(result);
  });

  app.post("/api/care-portal/cases/:caseId/intake-handoff", async (req, res) => {
    const session = await deps.requireCareTeam(req, res); if (!session) return;
    const scopedCase = await deps.requireScopedCase(session, res, req.params.caseId, "handoff.create", "Case not found."); if (!scopedCase) return;
    const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;
    const handoffBody = (body.handoff && typeof body.handoff === "object" ? body.handoff : {}) as Record<string, unknown>;
    const input = readHandoffInput({ ...handoffBody, sessionIds: body.sessionIds });
    const result = await handoffPlan(session, req.params.caseId, String(scopedCase.agency_id ?? ""), input);
    if ("error" in result) return res.status((result as any).status ?? 400).json({ error: result.error, code: (result as any).code });
    if (result.plan.some((item) => item.withheldReason === "not_completed")) return res.status(409).json({ error: "Every form in the handoff must be filled and signed by the client and staff first.", code: "not_completed" });
    // Create and send the handoff with the existing state-machine route (same validation, timers and audit).
    const original = req.body;
    req.body = { type: handoffBody.type, toAgencyId: input.toAgencyId ?? scopedCase.agency_id, toTeam: input.toTeam, providerId: handoffBody.providerId, nextStep: handoffBody.nextStep, priority: handoffBody.priority, shareIdentifiersConsent: handoffBody.shareIdentifiersConsent === true, eligibilityConfirmed: handoffBody.eligibilityConfirmed === true, capacityConfirmed: handoffBody.capacityConfirmed === true, send: true };
    const { res: proxy, captured } = captureResponse(res);
    try { await deps.createStaffHandoff(req, proxy); } finally { req.body = original; }
    if (captured.status !== 201 || !captured.body?.handoff?.id) return res.status(captured.status === 201 ? 500 : captured.status).json(captured.body ?? { error: "The handoff could not be created." });
    const handoffId = String(captured.body.handoff.id);
    const timestamp = now();
    for (const item of result.plan) {
      await db.execute("INSERT INTO intake_handoff_documents (id, handoff_id, case_id, session_id, file_id, shared, withheld_reason, part2, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [randomUUID(), handoffId, req.params.caseId, item.sessionId, item.fileId, item.shared, item.withheldReason, item.part2, session.user.id, timestamp]);
      if (item.shared) await db.execute("UPDATE intake_form_sessions SET handoff_id = ?, updated_at = ? WHERE id = ?", [handoffId, timestamp, item.sessionId]);
    }
    const reasons: Record<string, number> = {};
    for (const item of result.plan) if (item.withheldReason) reasons[item.withheldReason] = (reasons[item.withheldReason] ?? 0) + 1;
    const packetId = typeof body.packetId === "string" && SAFE_ID.test(body.packetId) ? body.packetId : null;
    await audit(req.params.caseId, session.user.id, "INTAKE_HANDOFF_CREATED", { handoffId, toAgencyId: input.toAgencyId ?? scopedCase.agency_id ?? null, toTeam: input.toTeam, shared: result.plan.filter((item) => item.shared).length, withheld: result.plan.filter((item) => !item.shared).length, withheldReasons: reasons, part2Shared: result.plan.some((item) => item.shared && item.part2) }, { packetId });
    await caseEvent(req.params.caseId, session.user.id, "INTAKE_HANDOFF_CREATED", { handoffId, shared: result.plan.filter((item) => item.shared).length, withheld: result.plan.filter((item) => !item.shared).length }, "Completed intake forms handed off.");
    res.locals.auditTargetId = handoffId;
    res.status(201).json({ handoff: captured.body.handoff, documents: result.plan, part2Notice: result.part2Notice });
  });

  /** The intake documents attached to a handoff, for its packet (shared ones only, plus a withheld count). */
  async function handoffIntakeDocuments(handoffId: string) {
    const [rows] = await db.query("SELECT d.shared, d.withheld_reason, d.part2, d.file_id, f.sha256, p.title FROM intake_handoff_documents d JOIN intake_form_sessions s ON s.id = d.session_id JOIN intake_packet_forms p ON p.id = s.packet_form_id LEFT JOIN case_document_files f ON f.id = d.file_id WHERE d.handoff_id = ?", [handoffId]);
    const list = rows as Row[];
    const shared = list.filter((row) => Boolean(Number(row.shared)) || row.shared === true);
    return {
      documents: shared.map((row) => ({ title: String(row.title), fileId: row.file_id ?? null, sha256: row.sha256 ?? null, part2: Boolean(Number(row.part2)) || row.part2 === true })),
      withheldCount: list.length - shared.length,
      part2Notice: shared.some((row) => Boolean(Number(row.part2)) || row.part2 === true) ? PART2_REDISCLOSURE_NOTICE : null,
    };
  }

  /** Called by the care-document signature route once the last required signature lands. */
  async function onCareDocumentSigned(documentType: string, actorUserId: string, req: Request | null) {
    if (!isIntakeDocumentType(documentType)) return null;
    const sessionId = documentType.slice(INTAKE_DOCUMENT_PREFIX.length);
    await db.execute("UPDATE intake_form_sessions SET status = 'signed', updated_at = ? WHERE id = ? AND status = 'awaiting_signatures'", [now(), sessionId]);
    return finalizeIntakeForm(sessionId, actorUserId, req);
  }

  return { finalizeIntakeForm, onCareDocumentSigned, handoffIntakeDocuments };
}
