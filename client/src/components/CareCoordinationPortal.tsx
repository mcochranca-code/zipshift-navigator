import React, { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, ClipboardSignature, RefreshCw } from "lucide-react";
import { Badge, Button, Card, List, ListRow, Notice, SectionHeader, StatePanel } from "./kit/Kit";
import { StaffField, StaffForm, StaffPageHeader } from "./staff/StaffKit";
import type { RouteFocus } from "../lib/routes";
import IntakePacketLibrary from "./IntakePacketLibrary";
import HandoffsPanel from "./HandoffsPanel";
import LongitudinalMilestonePanel from "./LongitudinalMilestonePanel";
import { SkeletonList } from "./motion/Loaders";

type Team = "intake_specialist" | "medical_specialist" | "peer_support_specialist" | "sud_specialist" | "behavioral_health_specialist" | "residential_care_specialist" | "care_coordinator";
type CareCase = { id: string; caseNumber: string; clientName: string; clientEmail: string | null; serviceCategory: string; status: string; priority: string; assignedName: string | null; intake: Record<string, any>; documentCount: number; signedDocumentCount: number; latestToTeam: string | null; latestHandoffStatus: string | null; createdAt: number; updatedAt: number };
type CareDocument = { id: string; documentType: string; title: string; status: "draft" | "ready" | "signed" | "void"; requiredRole: string | null; body: Record<string, any>; createdAt: number; updatedAt: number };
type Signature = { id: string; documentId: string; signerName: string; signerRole: string; signatureMethod: string; consentText: string; signedAt: number; accountName: string | null };
type Handoff = { id: string; fromTeam: Team; toTeam: Team; status: string; note: string; createdByName: string | null; acceptedByName: string | null; createdAt: number; acceptedAt: number | null };
type CaseDetail = { case: CareCase; documents: CareDocument[]; signatures: Signature[]; handoffs: Handoff[] };

const teams: Array<{ id: Team; label: string; description: string; accent: string }> = [
  { id: "intake_specialist", label: "Intake specialist", description: "Start a coordinated episode and complete front-door consent.", accent: "var(--zs-theme-primary-strong)" },
  { id: "medical_specialist", label: "Medi-Cal / medical", description: "Collect coverage authorization and medical care coordination forms.", accent: "var(--zs-theme-primary)" },
  { id: "peer_support_specialist", label: "Peer support", description: "Complete peer-support consent and warm handoffs.", accent: "var(--zs-color-accent-purple)" },
  { id: "sud_specialist", label: "SUD services", description: "Coordinate substance-use-disorder service transitions.", accent: "var(--zs-color-warning-text)" },
  { id: "behavioral_health_specialist", label: "Behavioral health", description: "Route behavioral-health care plans and releases.", accent: "var(--zs-color-danger-text)" },
  { id: "residential_care_specialist", label: "Residential care", description: "Prepare residential referral and placement handoffs.", accent: "var(--zs-color-warning-text)" },
  { id: "care_coordinator", label: "Care coordinator", description: "Monitor the cross-team episode and resolve missing steps.", accent: "var(--zs-color-info-text)" },
];
const documentTypes = [
  ["care_consent", "Care coordination consent"],
  ["medicaid_authorization", "Medi-Cal authorization"],
  ["release_of_information", "Release of information"],
  ["treatment_planning", "Treatment planning"],
  ["peer_support_consent", "Peer-support consent"],
  ["referral_handoff", "Referral handoff"],
] as const;
const teamLabel = (value: string | null | undefined) => teams.find((team) => team.id === value)?.label || value?.replaceAll("_", " ") || "Unassigned";
const formatDate = (value: number) => new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "include", ...init });
  const body = await response.text(); let parsed: any = null;
  try { parsed = body ? JSON.parse(body) : null; } catch { throw new Error("The service returned an unexpected response."); }
  if (!response.ok) throw new Error(parsed?.error || "Request failed.");
  return parsed as T;
}

export type CareDeepLink = { caseNumber?: string; focus?: RouteFocus; documentId?: string; fileId?: string; handoffId?: string };

/** Which section a deep link lands on. */
export function careSectionFor(focus?: RouteFocus): "documents" | "files" | "handoffs" | "milestones" | null {
  if (focus === "documents") return "documents";
  if (focus === "files") return "files";
  if (focus === "handoffs") return "handoffs";
  if (focus === "milestones" || focus === "tasks") return "milestones";
  return null;
}

export default function CareCoordinationPortal({ onBack, deepLink }: { onBack: () => void; deepLink?: CareDeepLink }) {
  const [team, setTeam] = useState<Team>("care_coordinator");
  const [cases, setCases] = useState<CareCase[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState<CaseDetail | null>(null);
  const [query, setQuery] = useState("");
  const [documentForm, setDocumentForm] = useState({ documentType: "care_consent", title: "Care coordination consent", requiredRole: "", fields: "{\n  \"clientAgreedToCoordination\": false,\n  \"preferredLanguage\": \"English\",\n  \"contactPermission\": false\n}" });
  const [documentErrors, setDocumentErrors] = useState<{ title?: string; fields?: string }>({});
  const [signatureForm, setSignatureForm] = useState({ signerName: "", signerRole: "", consentText: "I confirm that I reviewed this document with the client or authorized participant, explained the care coordination purpose, and recorded the response accurately." });
  const [signatureErrors, setSignatureErrors] = useState<{ signerName?: string; signerRole?: string }>({});
  const [handoffForm, setHandoffForm] = useState({ toTeam: "medical_specialist" as Team, note: "" });
  const [handoffErrors, setHandoffErrors] = useState<{ note?: string }>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [deepLinkMissing, setDeepLinkMissing] = useState(false);
  const linkedCase = useRef<string>("");
  const sectionRefs = { documents: useRef<HTMLDivElement>(null), files: useRef<HTMLDivElement>(null), handoffs: useRef<HTMLDivElement>(null), milestones: useRef<HTMLDivElement>(null) };
  const targetSection = careSectionFor(deepLink?.focus);

  const visibleCases = useMemo(() => { const normalized = query.trim().toLowerCase(); return cases.filter((item) => `${item.caseNumber} ${item.clientName} ${item.serviceCategory} ${item.latestToTeam || ""}`.toLowerCase().includes(normalized)); }, [cases, query]);
  const loadQueue = async (forTeam: Team = team) => { setLoading(true); setError(""); try { const result = await requestJson<{ cases: CareCase[] }>(`/api/care-portal/queue?team=${forTeam}`); setCases(result.cases); setSelectedId((current) => result.cases.some((item) => item.id === current) ? current : result.cases[0]?.id || ""); return result.cases; } catch (loadError) { setError(loadError instanceof Error ? loadError.message : "The care queue could not load."); return []; } finally { setLoading(false); } };
  const loadCase = async (caseId: string) => { if (!caseId) { setDetail(null); return; } try { setDetail(await requestJson<CaseDetail>(`/api/care-portal/cases/${caseId}`)); } catch (loadError) { setError(loadError instanceof Error ? loadError.message : "The care record could not open."); } };

  // Deep link: find the case by number, trying the current team first and then the others.
  const searching = useRef(false);
  const skipTeamLoad = useRef(false);
  useEffect(() => {
    const wanted = deepLink?.caseNumber;
    if (!wanted || linkedCase.current === wanted) return;
    linkedCase.current = wanted;
    searching.current = true;
    void (async () => {
      const order = [team, ...teams.map((item) => item.id).filter((id) => id !== team)];
      for (const candidate of order) {
        let result: CareCase[] = [];
        try { result = (await requestJson<{ cases: CareCase[] }>(`/api/care-portal/queue?team=${candidate}`)).cases; } catch { continue; }
        const match = result.find((item) => item.caseNumber === wanted);
        if (match) {
          if (candidate !== team) { skipTeamLoad.current = true; setTeam(candidate); }
          setCases(result); setSelectedId(match.id); setLoading(false); searching.current = false; return;
        }
      }
      searching.current = false;
      setDeepLinkMissing(true);
      await loadQueue();
    })();
  }, [deepLink?.caseNumber]);
  useEffect(() => {
    if (searching.current) return;
    if (skipTeamLoad.current) { skipTeamLoad.current = false; return; }
    void loadQueue(team);
  }, [team]);
  useEffect(() => { void loadCase(selectedId); }, [selectedId]);
  useEffect(() => {
    if (!detail || !targetSection || detail.case.caseNumber !== deepLink?.caseNumber) return;
    const node = sectionRefs[targetSection].current;
    node?.scrollIntoView?.({ block: "start" });
    (node?.querySelector("h2, h3") as HTMLElement | null)?.focus?.();
  }, [detail?.case.id, targetSection]);

  const linkedDocument = deepLink?.documentId && detail ? detail.documents.find((item) => item.id === deepLink.documentId && !detail.signatures.some((signature) => signature.documentId === item.id)) : undefined;

  const createDocument = async (event: React.FormEvent) => {
    event.preventDefault(); if (!selectedId) return;
    const errors: typeof documentErrors = {};
    if (!documentForm.title.trim()) errors.title = "Give the form a title.";
    let body: Record<string, unknown> = {};
    try { body = JSON.parse(documentForm.fields) as Record<string, unknown>; } catch { errors.fields = "The fields must be valid JSON, for example {\"contactPermission\": true}."; }
    setDocumentErrors(errors); if (Object.keys(errors).length) return;
    setSaving(true); setError("");
    try { await requestJson(`/api/care-portal/cases/${selectedId}/documents`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ documentType: documentForm.documentType, title: documentForm.title, requiredRole: documentForm.requiredRole || null, body }) }); setMessage("Form saved as a draft."); await loadCase(selectedId); await loadQueue(); } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "The form could not be saved."); } finally { setSaving(false); }
  };
  const signDocument = async (documentId: string) => {
    const errors: typeof signatureErrors = {};
    if (signatureForm.signerName.trim().length < 2) errors.signerName = "Enter who is signing.";
    if (signatureForm.signerRole.trim().length < 2) errors.signerRole = "Enter the signer's role.";
    setSignatureErrors(errors); if (Object.keys(errors).length) { document.getElementById("staff-field-signerName")?.focus(); return; }
    setSaving(true); setError("");
    try { await requestJson(`/api/care-portal/documents/${documentId}/signatures`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(signatureForm) }); setMessage("Signed and added to the case audit trail."); await loadCase(selectedId); await loadQueue(); } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "The document could not be signed."); } finally { setSaving(false); }
  };
  const sendHandoff = async (event: React.FormEvent) => {
    event.preventDefault(); if (!selectedId) return;
    const errors: typeof handoffErrors = {};
    if (handoffForm.note.trim().length < 5) errors.note = "Tell the receiving team what they need to know (a sentence is enough).";
    setHandoffErrors(errors); if (Object.keys(errors).length) return;
    setSaving(true); setError("");
    try { await requestJson(`/api/care-portal/cases/${selectedId}/handoffs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fromTeam: team, ...handoffForm }) }); setMessage(`Handoff sent to ${teamLabel(handoffForm.toTeam)}.`); setHandoffForm({ ...handoffForm, note: "" }); await loadCase(selectedId); await loadQueue(); } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "The handoff could not be sent."); } finally { setSaving(false); }
  };
  const updateHandoff = async (handoffId: string, status: "accepted" | "declined") => { setSaving(true); try { await requestJson(`/api/care-portal/handoffs/${handoffId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) }); setMessage(`Handoff ${status}.`); await loadCase(selectedId); await loadQueue(); } catch (saveError) { setError(saveError instanceof Error ? saveError.message : "The handoff could not be updated."); } finally { setSaving(false); } };

  const needsSignature = cases.filter((item) => item.documentCount > item.signedDocumentCount).length;
  const deep = (section: keyof typeof sectionRefs) => targetSection === section && detail?.case.caseNumber === deepLink?.caseNumber ? true : undefined;

  return (
    <div className="zs-stack" aria-labelledby="care-portal-title">
      <StaffPageHeader
        id="care-portal-title"
        eyebrow="Stages 2–4 · Consent, handoff, follow-up"
        title="Care coordination"
        subtitle="Pick a case, collect consent and signatures, then send a warm handoff. Everything is logged to the case."
        actions={<><Button tone="ghost" size="sm" onClick={onBack}>Back</Button><Button tone="secondary" size="sm" onClick={() => void loadQueue()}><RefreshCw size={16} aria-hidden="true" /> Refresh</Button></>}
      />
      {message ? <Notice tone="success">{message}</Notice> : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
      {deepLinkMissing ? <Notice tone="warning">Case {deepLink?.caseNumber} is not in any queue you can open. It may be closed or outside your scope; showing your queue instead.</Notice> : null}

      <div className="zs-grid-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
        <Card tone="flat"><div className="zs-stat"><span className="zs-stat__label">Open cases in this queue</span><span className="zs-stat__value">{cases.length}</span></div></Card>
        <Card tone="flat"><div className="zs-stat"><span className="zs-stat__label">Cases waiting on a signature</span><span className="zs-stat__value">{needsSignature}</span></div></Card>
        <Card tone="flat"><div className="zs-stat"><span className="zs-stat__label">Teams receiving handoffs</span><span className="zs-stat__value">{new Set(cases.map((item) => item.latestToTeam).filter(Boolean)).size}</span></div></Card>
      </div>

      <Card tone="flat">
        <label className="zs-field">Working as
          <select value={team} onChange={(event) => setTeam(event.target.value as Team)} aria-label="Choose your team">{teams.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select>
          <span className="zs-field__hint">{teams.find((item) => item.id === team)?.description}</span>
        </label>
      </Card>

      <div className="zs-care-layout">
        <Card aria-labelledby="care-queue-title">
          <SectionHeader id="care-queue-title" title={`Case queue (${visibleCases.length})`} />
          <label className="zs-field">Search<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Case number, client or service" aria-label="Search the case queue" /></label>
          {loading ? <StatePanel kind="loading" title="Loading the case queue…" /> : visibleCases.length ? (
            <List>
              {visibleCases.map((item) => (
                <li key={item.id}>
                  <ListRow
                    title={<>{item.caseNumber} · {item.clientName}</>}
                    subtitle={`${item.serviceCategory} · ${item.signedDocumentCount}/${item.documentCount} signed${item.latestToTeam ? ` · to ${teamLabel(item.latestToTeam)}` : ""}`}
                    meta={item.priority === "urgent" || item.priority === "high" ? <Badge tone="danger">{item.priority}</Badge> : <Badge tone="neutral">{item.priority}</Badge>}
                    onClick={() => setSelectedId(item.id)}
                    data-selected={selectedId === item.id || undefined}
                    ariaLabel={`${item.caseNumber}, ${item.clientName}${selectedId === item.id ? ", selected" : ""}`}
                  />
                </li>
              ))}
            </List>
          ) : <StatePanel kind="empty" title="No open cases in this queue" body="Choose another team above, or start a new intake." />}
        </Card>

        <div className="zs-stack">
          {detail ? <>
            <Card tone="accent" aria-labelledby="care-case-title">
              <p className="zs-eyebrow">{detail.case.caseNumber}</p>
              <h2 id="care-case-title" className="zs-card__title">{detail.case.clientName}</h2>
              <p className="zs-card__sub">{detail.case.serviceCategory} · {detail.case.priority} priority · {detail.case.status.replaceAll("_", " ")} · now with {detail.handoffs[0] ? teamLabel(detail.handoffs[0].toTeam) : "intake review"}</p>
              <dl className="zs-care-facts">
                <div><dt>Situation</dt><dd>{String(detail.case.intake.situation || "Not recorded")}</dd></div>
                <div><dt>Need</dt><dd>{Array.isArray(detail.case.intake.needs) ? detail.case.intake.needs.join(", ") : String(detail.case.serviceCategory)}</dd></div>
                <div><dt>Barrier</dt><dd>{String((detail.case.intake.handoff as any)?.failureReason || "Not recorded")}</dd></div>
              </dl>
            </Card>

            <div ref={sectionRefs.milestones} data-deep-linked={deep("milestones")}><LongitudinalMilestonePanel caseId={selectedId} team={team} onMessage={setMessage} onError={setError} /></div>
            <div ref={sectionRefs.files} data-deep-linked={deep("files")}><IntakePacketLibrary caseId={selectedId} onMessage={setMessage} onError={setError} openFileId={detail.case.caseNumber === deepLink?.caseNumber ? deepLink?.fileId : undefined} openDocument={linkedDocument ? { id: linkedDocument.id, title: linkedDocument.title } : null} /></div>
            <div ref={sectionRefs.handoffs} data-deep-linked={deep("handoffs")}><HandoffsPanel caseId={selectedId} onMessage={setMessage} onError={setError} /></div>

            <div ref={sectionRefs.documents} data-deep-linked={deep("documents")}>
              <Card aria-labelledby="care-docs-title">
                <SectionHeader id="care-docs-title" title="Forms to sign" />
                {detail.documents.length ? (
                  <List>
                    {detail.documents.map((document) => {
                      const signature = detail.signatures.find((item) => item.documentId === document.id);
                      return (
                        <li key={document.id}>
                          <ListRow
                            data-deep-linked={deepLink?.documentId === document.id || undefined}
                            icon={signature ? <CheckCircle2 size={18} /> : <ClipboardSignature size={18} />}
                            title={document.title}
                            subtitle={signature ? `Signed by ${signature.signerName} · ${formatDate(signature.signedAt)}` : `${document.documentType.replaceAll("_", " ")} · ${document.status}`}
                            action={signature ? <Badge tone="success">Signed</Badge> : <Button size="sm" disabled={saving} onClick={() => void signDocument(document.id)}>Sign</Button>}
                          />
                        </li>
                      );
                    })}
                  </List>
                ) : <StatePanel kind="empty" title="No forms yet" body="Create the first form for this case below." />}
              </Card>
            </div>

            <StaffForm id="care-sign" title="Who is signing" helper="Typed acknowledgement recorded in the audit trail. Use Sign on a form above after filling this in." submitLabel="Save signer" onSubmit={(event) => { event.preventDefault(); const next = { ...signatureErrors }; if (signatureForm.signerName.trim().length >= 2) delete next.signerName; if (signatureForm.signerRole.trim().length >= 2) delete next.signerRole; setSignatureErrors(next); }}>
              <StaffField label="Signer name" name="signerName" error={signatureErrors.signerName}>{(props) => <input {...props} value={signatureForm.signerName} onChange={(event) => setSignatureForm({ ...signatureForm, signerName: event.target.value })} autoComplete="name" />}</StaffField>
              <StaffField label="Signer role" name="signerRole" hint="For example: client, guardian, intake specialist" error={signatureErrors.signerRole}>{(props) => <input {...props} value={signatureForm.signerRole} onChange={(event) => setSignatureForm({ ...signatureForm, signerRole: event.target.value })} />}</StaffField>
              <StaffField label="What the signer confirms" name="consentText">{(props) => <textarea {...props} rows={3} value={signatureForm.consentText} onChange={(event) => setSignatureForm({ ...signatureForm, consentText: event.target.value })} />}</StaffField>
            </StaffForm>

            <StaffForm id="care-create" step={1} total={2} title="Create a form" helper="Pick the form type and give it a title. It saves as a draft that someone signs next." errorSummary={Object.keys(documentErrors).length ? "Fix the highlighted fields to save the form." : null} busy={saving} submitLabel="Save draft form" onSubmit={createDocument}>
              <StaffField label="Form type" name="documentType">{(props) => <select {...props} value={documentForm.documentType} onChange={(event) => setDocumentForm({ ...documentForm, documentType: event.target.value, title: documentTypes.find(([id]) => id === event.target.value)?.[1] || documentForm.title })}>{documentTypes.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>}</StaffField>
              <StaffField label="Title" name="title" error={documentErrors.title}>{(props) => <input {...props} value={documentForm.title} onChange={(event) => setDocumentForm({ ...documentForm, title: event.target.value })} />}</StaffField>
              <StaffField label="Form fields (JSON)" name="fields" hint="Structured answers stored with the form." error={documentErrors.fields}>{(props) => <textarea {...props} rows={5} value={documentForm.fields} onChange={(event) => setDocumentForm({ ...documentForm, fields: event.target.value })} style={{ fontFamily: "ui-monospace, monospace", fontSize: 12 }} />}</StaffField>
            </StaffForm>

            <StaffForm id="care-handoff" step={2} total={2} title="Send a warm handoff" helper="Send only what the receiving team needs to take the next step." errorSummary={Object.keys(handoffErrors).length ? "Add a note before sending." : null} busy={saving} submitLabel="Send handoff" onSubmit={sendHandoff}>
              <StaffField label="Receiving team" name="toTeam">{(props) => <select {...props} value={handoffForm.toTeam} onChange={(event) => setHandoffForm({ ...handoffForm, toTeam: event.target.value as Team })}>{teams.filter((item) => item.id !== team).map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select>}</StaffField>
              <StaffField label="Note for the receiving team" name="note" error={handoffErrors.note}>{(props) => <textarea {...props} rows={4} value={handoffForm.note} onChange={(event) => setHandoffForm({ ...handoffForm, note: event.target.value })} placeholder="What does the receiving team need to know?" />}</StaffField>
            </StaffForm>

            <Card aria-labelledby="care-handoff-history-title">
              <SectionHeader id="care-handoff-history-title" title="Handoff history" />
              {detail.handoffs.length ? (
                <List>
                  {detail.handoffs.map((handoff) => (
                    <li key={handoff.id}>
                      <ListRow
                        data-deep-linked={deepLink?.handoffId === handoff.id || undefined}
                        title={<>{teamLabel(handoff.fromTeam)} → {teamLabel(handoff.toTeam)}</>}
                        subtitle={`${handoff.note || "No note"} · ${formatDate(handoff.createdAt)}`}
                        meta={<Badge tone={handoff.status === "accepted" ? "success" : handoff.status === "declined" ? "danger" : "warning"}>{handoff.status}</Badge>}
                        action={handoff.status === "pending" && handoff.toTeam === team ? <span className="zs-btn-row"><Button size="sm" tone="success" disabled={saving} onClick={() => void updateHandoff(handoff.id, "accepted")}>Accept</Button><Button size="sm" tone="danger" disabled={saving} onClick={() => void updateHandoff(handoff.id, "declined")}>Decline</Button></span> : undefined}
                      />
                    </li>
                  ))}
                </List>
              ) : <StatePanel kind="empty" title="No handoffs yet" body="Send the first one with the form above." />}
            </Card>
          </> : <StatePanel kind="info" title="Pick a case to begin" body="Choose a case from the queue to collect consent, sign forms or send a warm handoff." />}
        </div>
      </div>
    </div>
  );
}
