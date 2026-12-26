import React, { useEffect, useMemo, useRef, useState } from "react";
import { BarChart3, BookOpen, ClipboardCheck, ClipboardList, Download, FileJson, FlaskConical, FolderKanban, ImageDown, LayoutDashboard, MessageSquare, Send, Settings2, ShieldCheck, UsersRound, type LucideIcon } from "lucide-react";
import YellowBookEncounter from "./YellowBookEncounter";
import AdminControlCenter from "./AdminControlCenter";
import StaffInvitesPanel from "./StaffInvitesPanel";
import { MfaChallenge, MfaEnrollment, StaffAuthShell } from "./StaffAuth";
import AccessOutcomeRecorder from "./AccessOutcomeRecorder";
import AccessOutcomesPanel from "./AccessOutcomesPanel";
import ListingReportsPanel from "./ListingReportsPanel";
import PathwayAuditPanel from "./PathwayAuditPanel";
import HandoffClosureReportPanel from "./HandoffClosureReportPanel";
import ExportApprovalPanel from "./ExportApprovalPanel";
import { useDialogA11y } from "../lib/a11y";
import { Button, StatePanel } from "./kit/Kit";
import { StaffPageHeader } from "./staff/StaffKit";
import { BRAND } from "../lib/brand";
import { ACCESS_OUTCOME_LABELS, HOUSING_STATUS_LABELS, isAccessOutcome, isHousingStatus } from "../../../shared/accessOutcomes";
import { canAccessIdentifiedData, isResearchOnly } from "../../../shared/accessPolicy";

type StaffRole = "admin" | "researcher";
type StaffSection = "overview" | "outcomes" | "navigator" | "directory" | "cases" | "research" | "yellowbook" | "reports" | "team";

const sectionIcons: Record<StaffSection, LucideIcon> = { overview: LayoutDashboard, outcomes: ClipboardCheck, navigator: UsersRound, directory: FolderKanban, cases: ClipboardList, research: FlaskConical, yellowbook: BookOpen, reports: BarChart3, team: Settings2 };

interface WorkspaceUser {
  id: string;
  email: string;
  displayName: string;
  role: StaffRole | "client";
  specialistRole?: string | null;
}

interface CaseRecord {
  id: string;
  caseNumber: string;
  clientName: string;
  clientEmail: string | null;
  providerId: string | null;
  serviceCategory: string;
  status: "new" | "in_progress" | "pending" | "completed" | "denied" | "closed";
  priority: "low" | "standard" | "high" | "urgent";
  assignedTo: string | null;
  studyId?: string | null;
  resolutionNotes: string;
  housingStatus?: string | null;
  sdohConsent?: boolean;
  contactPreference?: string | null;
  accessOutcome?: string | null;
  connectedAt?: number | null;
  createdAt: number;
  updatedAt: number;
}

interface DirectoryResource {
  id: string;
  sourceId: string;
  name: string;
  category: string;
  city: string;
  address: string;
  phone: string;
  verified: boolean;
  requiredDocs: string[];
}

/** Report counts of 1–10 arrive as null (small-cell suppression, minimum 11). */
type Count = number | null;
const showCount = (value: Count) => (value === null ? "<11" : value);
const showRate = (value: Count) => (value === null ? "Suppressed" : `${value}%`);

interface ReportSummary {
  minimumCellSize?: number;
  summary: {
    totalCases: Count;
    openCases: Count;
    completedCases: Count;
    completionRate: Count;
    totalDirectoryResources: number;
    verifiedDirectoryResources: number;
  };
  byStatus: Record<string, Count>;
  events: Array<{ eventType: string; count: Count }>;
}

interface ZipDemandReport {
  periodDays: number;
  minimumCohort: number;
  methodology: string;
  demand: Array<{ zipCode: string; searchCount: number | null; suppressed: boolean }>;
}

interface FieldTestReport {
  periodDays: number;
  privacy: string;
  events: Array<{ eventType: string; count: Count; participants: Count }>;
  rates?: { completion: Count; dropoff: Count };
  history: Array<{ date: string; guidedStart: Count; guidedCompletion: Count; guidedDropoff: Count; completionRate: Count; dropoffRate: Count }>;
}

interface StudyRecord { id: string; studyKey: string; title: string; description: string | null; status: string; protocolVersion: string; }
interface ResearchParticipant { id: string; pseudonym: string; participantKey?: string; enrollmentStatus: "enrolled" | "withdrawn"; caseNumber: string | null; consentedAt: number; withdrawnAt: number | null; retentionUntil: number | null; assessmentCount: number; lastAssessmentAt: number | null; createdAt: number; updatedAt: number; }
interface ResearchConfig { dictionaries: Array<{ id: string; version: string; title: string; status: string; variableCount?: number }>; instruments: Array<{ id: string; instrumentKey: string; version: string; title: string; status: string; itemCount?: number }>; protocols: Array<{ id: string; version: string; title: string; status: string }>; consentDocuments: Array<{ id: string; purpose: string; version: string; language: string; title: string; status: string }>; readOnly: boolean; }
interface ResearchAssessment { id: string; instrumentKey: string; instrumentVersion: string; responses: Record<string, unknown>; score: number | null; status: string; createdAt: number; }

interface StaffWorkspaceProps {
  role: StaffRole;
  onBack: () => void;
  onSessionChange?: (user: WorkspaceUser | null) => void;
  /** Section and record from a deep link (?screen=admin-dashboard&section=cases&case=…&focus=outcome). */
  section?: StaffSection;
  focus?: string;
  caseId?: string;
  caseNumber?: string;
  participantId?: string;
  /** Inside StaffShell: the shell's stage sidebar replaces this screen's own. */
  embedded?: boolean;
  /** Called once after a fresh sign-in (Home sends staff to the staff home). */
  onSignedIn?: () => void;
}

const STATUS_OPTIONS = ["new", "in_progress", "pending", "completed", "denied", "closed"] as const;
const PRIORITY_OPTIONS = ["low", "standard", "high", "urgent"] as const;
const ZIPSHIFT_MARK = BRAND.zipshiftMark;

/** Which journey stage each section serves (shown as the page eyebrow). */
const sectionStage: Record<StaffSection, string> = { overview: "Overview", outcomes: "Stage 5 · Outcome and closure", navigator: "Stage 1 · New intake", directory: "Admin tools", cases: "Stage 5 · Outcome and closure", research: "Admin tools", yellowbook: "Stage 2 · Screening and consent", reports: "Admin tools", team: "Admin tools" };

const sectionLabels: Record<StaffSection, string> = {
  overview: "See activity",
  outcomes: "Review outcomes",
  navigator: "Open my caseload",
  directory: "Keep the directory current",
  cases: "Record outcomes",
  research: "Manage research studies",
  reports: "Run reports",
  team: "Manage team and agencies",
  yellowbook: "Write encounter notes",
};

function formatDate(timestamp: number) {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(new Date(timestamp));
}

function statusClass(status: string) {
  if (status === "completed") return "bg-[var(--zs-color-success-soft)] text-[var(--zs-color-success-text)]";
  if (status === "denied") return "bg-[var(--zs-color-danger-soft)] text-[var(--zs-color-danger-text)]";
  if (status === "in_progress") return "bg-[var(--zs-theme-primary-soft)] text-[var(--zs-theme-primary-strong)]";
  if (status === "pending") return "bg-[var(--zs-color-warning-soft)] text-[var(--zs-color-warning-text)]";
  if (status === "closed") return "bg-[var(--zs-color-surface-sunken)] text-[var(--zs-theme-text)]";
  return "bg-[var(--zs-theme-primary-soft)] text-[var(--zs-theme-primary-strong)]";
}

function downloadHighResolutionPng(svg: string, filename: string, width: number, height: number) {
  const image = new Image();
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  image.onload = () => {
    const scale = 3;
    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = height * scale;
    const context = canvas.getContext("2d");
    if (!context) { URL.revokeObjectURL(objectUrl); return; }
    context.fillStyle = "var(--zs-theme-surface)";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((output) => {
      if (!output) { URL.revokeObjectURL(objectUrl); return; }
      const downloadUrl = URL.createObjectURL(output);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = filename;
      link.click();
      window.setTimeout(() => { URL.revokeObjectURL(downloadUrl); URL.revokeObjectURL(objectUrl); }, 1000);
    }, "image/png");
  };
  image.onerror = () => URL.revokeObjectURL(objectUrl);
  image.src = objectUrl;
}

function escapeXml(value: string) {
  return value.replace(/[&<>\"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[character] || character);
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "include", ...init });
  const body = await response.text();
  let parsed: any = null;
  try {
    parsed = body ? JSON.parse(body) : null;
  } catch {
    throw new Error("The server returned an unexpected response.");
  }
  if (!response.ok) throw new Error(parsed?.error || "Request failed.");
  return parsed as T;
}

function LoginPanel({ role, onAuthenticated, onBack }: { role: StaffRole; onAuthenticated: () => void; onBack: () => void }) {
  const [needsSetup, setNeedsSetup] = useState(false);
  const [setupToken, setSetupToken] = useState("");
  const [challenge, setChallenge] = useState<string | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (role !== "admin") {
      setLoading(false);
      return;
    }
    requestJson<{ needsAdminSetup: boolean }>("/api/setup/status")
      .then((data) => setNeedsSetup(data.needsAdminSetup))
      .catch(() => setError("Unable to check administrator setup."))
      .finally(() => setLoading(false));
  }, [role]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const result = await requestJson<{ mfaRequired?: boolean; challenge?: string; mfaEnrollmentRequired?: boolean }>(needsSetup ? "/api/setup/admin" : "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(needsSetup ? { displayName: name, email, password, setupToken } : { email, password }),
      });
      // Staff always finish with a second step: a code, or first-time authenticator setup.
      if (result?.mfaRequired && result.challenge) setChallenge(result.challenge);
      else if (result?.mfaEnrollmentRequired) setEnrolling(true);
      else onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in.");
    } finally {
      setSubmitting(false);
    }
  };

  if (challenge) return <StaffAuthShell><MfaChallenge challenge={challenge} onDone={onAuthenticated} onCancel={() => { setChallenge(null); setPassword(""); }} /></StaffAuthShell>;
  if (enrolling) return <StaffAuthShell><MfaEnrollment onDone={onAuthenticated} /></StaffAuthShell>;

  return (
    <div className="zs-scope-blue zs-auth-shell">
      <form onSubmit={submit} className="zs-card zs-auth-card" aria-labelledby="staff-login-title">
        <div className="mb-7">
          <div className="zs-brand-chip mb-4 flex h-11 w-11 items-center justify-center rounded-xl p-1.5"><img src={ZIPSHIFT_MARK} alt="ZipShift" width={32} height={32} className="h-full w-full object-contain" /></div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-brand">ZipShift {role === "admin" ? "Admin Portal" : "Research Portal"}</p>
          <h1 id="staff-login-title" className="mt-2 text-3xl font-black tracking-tight text-[var(--zs-theme-title)]">{needsSetup ? "Set up the first administrator" : `Sign in to ${role === "admin" ? "Admin" : "Researcher"} workspace`}</h1>
          <p className="mt-2 text-sm leading-6 text-[var(--zs-theme-muted)]">{needsSetup ? "Create the first administrator account with the setup token from the deployment settings. Everyone else joins by invite, and every staff account uses two-step sign-in." : "Sign in with your staff account and your authenticator app. Staff sessions end after 30 minutes idle or 12 hours."}</p>
        </div>
        {error && <div className="mb-4 rounded-lg border border-[color-mix(in_srgb,var(--zs-color-danger)_35%,transparent)] bg-[var(--zs-color-danger-soft)] p-3 text-sm text-[var(--zs-color-danger-text)]">{error}</div>}
        {loading ? <div className="py-8 text-center text-sm text-[var(--zs-theme-muted)]">Checking workspace access…</div> : <>
          {needsSetup && <label className="mb-4 block text-sm font-semibold text-[var(--zs-theme-text)]">Setup token<input required type="password" autoComplete="off" value={setupToken} onChange={(event) => setSetupToken(event.target.value)} className="mt-1.5 w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 outline-none focus:border-brand" placeholder="ADMIN_BOOTSTRAP_TOKEN" /></label>}
          {needsSetup && <label className="mb-4 block text-sm font-semibold text-[var(--zs-theme-text)]">Display name<input required value={name} onChange={(event) => setName(event.target.value)} className="mt-1.5 w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 outline-none focus:border-brand" placeholder="Operations lead" /></label>}
          <label className="mb-4 block text-sm font-semibold text-[var(--zs-theme-text)]">Email address<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} className="mt-1.5 w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 outline-none focus:border-brand" placeholder="name@organization.org" /></label>
          <label className="mb-6 block text-sm font-semibold text-[var(--zs-theme-text)]">Password<input required minLength={12} type="password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1.5 w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 outline-none focus:border-brand" placeholder="At least 12 characters" /></label>
          <button disabled={submitting} className="w-full rounded-lg bg-brand px-4 py-3 text-sm font-bold text-white transition hover:bg-[var(--zs-theme-primary)] disabled:cursor-not-allowed disabled:opacity-60">{submitting ? "Working…" : needsSetup ? "Create administrator" : "Sign in"}</button>
          <button type="button" onClick={onBack} className="mt-3 w-full rounded-lg border border-[var(--zs-color-border)] px-4 py-3 text-sm font-semibold text-[var(--zs-theme-muted)] hover:bg-[var(--zs-theme-surface-muted)]">Back to Navigator</button>
        </>}
      </form>
    </div>
  );
}

export default function StaffWorkspace({ role, onBack, onSessionChange, section, focus, caseId, caseNumber, participantId, embedded = false, onSignedIn }: StaffWorkspaceProps) {
  const [user, setUser] = useState<WorkspaceUser | null>(null);
  const [capabilities, setCapabilities] = useState<string[]>([]);
  const [mfaPending, setMfaPending] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [activeSection, setActiveSection] = useState<StaffSection>(role === "admin" ? "cases" : "overview");
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [selectedCase, setSelectedCase] = useState<CaseRecord | null>(null);
  const [fhirCase, setFhirCase] = useState<CaseRecord | null>(null);
  const [yellowBookCase, setYellowBookCase] = useState<CaseRecord | null>(null);
  const [caseStatus, setCaseStatus] = useState("all");
  const [directory, setDirectory] = useState<DirectoryResource[]>([]);
  const [directorySearch, setDirectorySearch] = useState("");
  const [report, setReport] = useState<ReportSummary | null>(null);
  const [zipDemand, setZipDemand] = useState<ZipDemandReport | null>(null);
  const [fieldTest, setFieldTest] = useState<FieldTestReport | null>(null);
  const [studies, setStudies] = useState<StudyRecord[]>([]);
  const [selectedStudyId, setSelectedStudyId] = useState("");
  const [researchParticipants, setResearchParticipants] = useState<ResearchParticipant[]>([]);
  const [researchConfig, setResearchConfig] = useState<ResearchConfig | null>(null);
  const [selectedParticipantId, setSelectedParticipantId] = useState("");
  const [selectedAssessments, setSelectedAssessments] = useState<ResearchAssessment[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Research-only accounts (no care-team assignment) see de-identified and
  // aggregate tools only; the server refuses the rest with 403 regardless.
  const researchOnly = isResearchOnly(user);
  const identifiedAccess = canAccessIdentifiedData(user);
  // Directory stewards are research-tier accounts; they also get the directory section and its problem-report queue.
  const steward = capabilities.includes("directory.edit") && researchOnly;
  const canStudy = role === "admin" || capabilities.includes("research.study");
  const navigation = useMemo<StaffSection[]>(() => role === "admin" ? ["overview", "outcomes", "navigator", "directory", "cases", "research", "yellowbook", "reports", "team"] : researchOnly ? (steward ? ["overview", "outcomes", "directory", "research", "reports"] : ["overview", "outcomes", "research", "reports"]) : ["overview", "outcomes", "navigator", "cases", "research", "yellowbook", "reports"], [role, researchOnly, steward]);

  const loadSession = async () => {
    setCheckingSession(true);
    try {
      const data = await requestJson<{ user: WorkspaceUser; mfa?: { verified: boolean } | null; staff?: { capabilities?: string[] } | null }>("/api/auth/me");
      setCapabilities(Array.isArray(data.staff?.capabilities) ? data.staff!.capabilities! : []);
      setMfaPending(data.mfa?.verified === false);
      setUser(data.user);
      onSessionChange?.(data.user);
      if (data.user.role !== role) setError(`This account is not authorized for the ${role} workspace.`);
      else setActiveSection(section ?? (role === "admin" ? "team" : "overview"));
    } catch {
      setUser(null);
      onSessionChange?.(null);
    } finally {
      setCheckingSession(false);
    }
  };

  useEffect(() => { void loadSession(); }, []);
  // Follow the deep link when the shell's menu changes section.
  useEffect(() => { if (section && user) setActiveSection(section); }, [section]);
  // Open the exact record a deep link names: a case to record its outcome, or a study participant.
  const focusedOnce = useRef("");
  useEffect(() => {
    const key = `${caseId ?? ""}|${caseNumber ?? ""}|${focus ?? ""}`;
    if ((!caseId && !caseNumber) || focusedOnce.current === key || !cases.length) return;
    const match = cases.find((record) => record.id === caseId || record.caseNumber === caseNumber);
    if (!match) return;
    focusedOnce.current = key;
    setSelectedCase({ ...match });
  }, [cases, caseId, caseNumber, focus]);
  useEffect(() => { if (participantId) setSelectedParticipantId(participantId); }, [participantId]);

  const loadCases = async () => {
    setLoadingData(true);
    try {
      const query = activeSection === "navigator" || activeSection === "research" || caseStatus === "all" ? "" : `?status=${caseStatus}`;
      const data = await requestJson<{ cases: CaseRecord[] }>(`/api/staff/cases${query}`);
      setCases(data.cases);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load cases.");
    } finally { setLoadingData(false); }
  };

  const loadDirectory = async () => {
    setLoadingData(true);
    try {
      const search = directorySearch ? `?search=${encodeURIComponent(directorySearch)}` : "";
      const data = await requestJson<{ resources: DirectoryResource[] }>(`/api/directory${search}`);
      setDirectory(data.resources);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load the directory.");
    } finally { setLoadingData(false); }
  };

  const loadReport = async () => {
    setLoadingData(true);
    try {
      const [data, zipData, fieldTestData] = await Promise.all([
        requestJson<ReportSummary>("/api/staff/reports/summary"),
        requestJson<ZipDemandReport>("/api/staff/reports/zip-demand"),
        requestJson<FieldTestReport>("/api/staff/reports/field-test"),
      ]);
      setReport(data);
      setZipDemand(zipData);
      setFieldTest(fieldTestData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load reports.");
    } finally { setLoadingData(false); }
  };

  const loadResearch = async () => {
    setLoadingData(true);
    try {
      const studyData = await requestJson<{ studies: StudyRecord[] }>("/api/research/studies");
      setStudies(studyData.studies);
      const studyId = studyData.studies.find((study) => study.id === selectedStudyId)?.id || studyData.studies[0]?.id || "";
      setSelectedStudyId(studyId);
      if (studyId && !canStudy) {
        // Research coders record pathway-audit codings only; participant tools stay closed to them.
        setResearchParticipants([]); setResearchConfig(null);
      } else if (studyId) {
        const [participantData, configData] = await Promise.all([
          requestJson<{ participants: ResearchParticipant[] }>(`/api/research/studies/${studyId}/participant-controls`),
          requestJson<ResearchConfig>(`/api/research/studies/${studyId}/research-config`),
        ]);
        setResearchParticipants(participantData.participants);
        setResearchConfig(configData);
      } else {
        setResearchParticipants([]); setResearchConfig(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load research workspace.");
    } finally { setLoadingData(false); }
  };

  const loadParticipantAssessments = async (participantId: string) => {
    if (!participantId) { setSelectedAssessments([]); return; }
    try {
      const data = await requestJson<{ assessments: ResearchAssessment[] }>(`/api/research/participant-controls/${participantId}/assessments`);
      setSelectedAssessments(data.assessments);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to load assessment history."); }
  };

  useEffect(() => {
    if (!user || user.role !== role) return;
    if (!navigation.includes(activeSection)) { setActiveSection("overview"); return; }
    if (identifiedAccess && (activeSection === "cases" || activeSection === "yellowbook" || activeSection === "navigator" || activeSection === "research")) void loadCases();
    if (activeSection === "directory") void loadDirectory();
    if (activeSection === "overview" || activeSection === "reports") void loadReport();
    if (activeSection === "research") void loadResearch();
  }, [user, role, activeSection, caseStatus]);

  useEffect(() => { if (activeSection === "research" && selectedStudyId) void loadResearch(); }, [selectedStudyId]);
  useEffect(() => { void loadParticipantAssessments(selectedParticipantId); }, [selectedParticipantId]);

  const updateCase = async () => {
    if (!selectedCase) return;
    try {
      await requestJson(`/api/staff/cases/${selectedCase.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: selectedCase.status, priority: selectedCase.priority, resolutionNotes: selectedCase.resolutionNotes }),
      });
      setSelectedCase(null);
      await loadCases();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update case.");
    }
  };

  const advanceNavigatorCase = async (record: CaseRecord) => {
    const nextStatus: Record<string, CaseRecord["status"]> = { new: "in_progress", in_progress: "pending", pending: "completed" };
    const status = nextStatus[record.status];
    if (!status) return;
    if (status === "completed" && !record.accessOutcome) {
      // Closing the loop needs an outcome: open the case so staff record whether the person was connected.
      setSelectedCase({ ...record });
      return;
    }
    try {
      await requestJson(`/api/staff/cases/${record.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status, resolutionNotes: `Navigator stage advanced to ${status.replaceAll("_", " ")}.` }) });
      await loadCases();
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to advance the referral stage."); }
  };

  const logout = async () => {
    await requestJson("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    setUser(null);
  };

  if (checkingSession) return <div className="zs-scope-blue zs-auth-shell"><StatePanel kind="loading" title="Loading the staff workspace…" /></div>;
  if (user && user.role === role && mfaPending) return <StaffAuthShell><MfaEnrollment onDone={() => void loadSession()} /></StaffAuthShell>;
  if (!user || user.role !== role) return <LoginPanel role={role} onAuthenticated={() => { setActiveSection(section ?? (role === "admin" ? "team" : "overview")); void loadSession().then(() => onSignedIn?.()); }} onBack={onBack} />;

  const title = ({ overview: "Activity overview", outcomes: "Access outcomes", navigator: "My caseload", directory: "Service directory", cases: role === "admin" ? "Cases and outcomes" : "Research cases", research: "Research and studies", yellowbook: "Encounter notes (YellowBook)", reports: "Reports and exports", team: "Team and agencies" } as Record<StaffSection, string>)[activeSection];
  const subtitle = activeSection === "outcomes" ? "Whether people reach referred services, how long it takes, and what blocks them — by housing status, de-identified." : activeSection === "overview" ? "Analyze live case activity, provider coverage, and event signals (small counts suppressed)." : activeSection === "navigator" ? "Coordinate pseudonymized caseloads, referral stages, secure chat, and FHIR previews." : activeSection === "directory" ? "Browse the imported Stanislaus and Turlock resource directory, with provenance retained." : activeSection === "cases" ? "Track secure service requests, assign outcomes, and close the loop on access." : activeSection === "research" ? "Enroll consented participants, collect versioned measures, and preserve retention controls." : activeSection === "yellowbook" ? "Open a Ceramic-style, case-linked encounter record." : activeSection === "reports" ? "Generate audit-ready summaries and export real case activity." : "Invite staff by role and agency, manage agencies, and keep access least-privilege.";

  const MainTag = embedded ? "div" : "main";
  return (
    <div className={embedded ? "zs-staff" : "zs-staff-shell zs-staff zs-scope-blue"}>
      {embedded ? null : <aside className="zs-staff-sidebar" aria-label="Workspace sections">
        <div className="zs-staff-sidebar__brand"><div><strong>ZipShift</strong><span className="zs-staff-sidebar__caption">{role === "admin" ? "ADMIN WORKSPACE" : "RESEARCH WORKSPACE"}</span></div></div>
        <nav aria-label="Workspace sections"><ul className="zs-staff-nav-group" style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 2 }}>
          {navigation.map((item) => { const Icon = sectionIcons[item]; return <li key={item}><button type="button" onClick={() => setActiveSection(item)} className="zs-staff-nav-item" aria-current={activeSection === item ? "page" : undefined}><Icon size={17} aria-hidden="true" />{sectionLabels[item]}</button></li>; })}
        </ul></nav>
        <div className="zs-staff-sidebar__foot"><p className="zs-staff-sidebar__who">{user.displayName}</p><button type="button" className="zs-staff-nav-item" onClick={() => void logout()}>Sign out</button></div>
      </aside>}

      <MainTag className={embedded ? "min-w-0" : "zs-staff-main"} aria-labelledby="staff-workspace-title">
        <StaffPageHeader id="staff-workspace-title" eyebrow={sectionStage[activeSection]} title={title} subtitle={subtitle} actions={<Button tone="ghost" size="sm" onClick={onBack}>Exit workspace</Button>} />
        {error && <div className="zs-notice zs-notice--error" role="alert" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 16 }}><span>{error}</span><Button tone="ghost" size="sm" onClick={() => setError(null)} aria-label="Dismiss error">Dismiss</Button></div>}

        {activeSection === "overview" && <AnalyticsPanel report={report} fieldTest={fieldTest} loading={loadingData} onOpenReports={() => setActiveSection("reports")} onOpenCases={identifiedAccess ? () => setActiveSection("cases") : undefined} />}
        {activeSection === "outcomes" && <><AccessOutcomesPanel /><div className="mt-6"><HandoffClosureReportPanel /></div></>}
        {activeSection === "navigator" && <NavigatorPanel cases={cases} loading={loadingData} onAdvance={(record) => void advanceNavigatorCase(record)} onSelect={(record) => setSelectedCase({ ...record })} onOpenFhir={(record) => { setFhirCase(record); void requestJson("/api/staff/navigator-events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ caseId: record.id, eventType: "NAVIGATOR_FHIR_PREVIEWED", details: { caseNumber: record.caseNumber } }) }).catch((err) => setError(err instanceof Error ? err.message : "Unable to log the FHIR preview.")); }} />}
        {activeSection === "directory" && <div className="mb-6"><ListingReportsPanel /></div>}
        {activeSection === "directory" && <DirectoryPanel loading={loadingData} resources={directory} search={directorySearch} onSearch={setDirectorySearch} onSubmit={() => void loadDirectory()} />}
        {activeSection === "cases" && <CasesPanel cases={cases} loading={loadingData} filter={caseStatus} onFilter={setCaseStatus} onSelect={setSelectedCase} onOpenYellowBook={(record) => { setYellowBookCase(record); setActiveSection("yellowbook"); }} />}
        {activeSection === "research" && <ResearchConsole studies={studies} selectedStudyId={selectedStudyId} onStudyChange={(value) => { setSelectedStudyId(value); setSelectedParticipantId(""); }} config={researchConfig} participants={researchParticipants} cases={identifiedAccess ? cases.filter((record) => record.studyId === selectedStudyId) : []} canEnroll={identifiedAccess} loading={loadingData} selectedParticipantId={selectedParticipantId} onParticipantChange={setSelectedParticipantId} assessments={selectedAssessments} onRefresh={() => { void loadResearch(); if (selectedParticipantId) void loadParticipantAssessments(selectedParticipantId); }} onError={setError} />}
        {activeSection === "research" && selectedStudyId && <div className="mt-6"><PathwayAuditPanel studyId={selectedStudyId} canExport={role === "admin" || capabilities.includes("research.export")} /></div>}
        {activeSection === "yellowbook" && (yellowBookCase ? <YellowBookEncounter caseId={yellowBookCase.id} caseNumber={yellowBookCase.caseNumber} clientName={yellowBookCase.clientName} serviceCategory={yellowBookCase.serviceCategory} onBack={() => setActiveSection("cases")} /> : <YellowBookLauncher cases={cases} loading={loadingData} onOpen={(record) => setYellowBookCase(record)} />)}
        {activeSection === "reports" && <ReportsPanel report={report} zipDemand={zipDemand} loading={loadingData} canExportCases={identifiedAccess} />}
        {activeSection === "team" && <div className="space-y-6"><StaffInvitesPanel /><AdminControlCenter /></div>}
      </MainTag>

      {selectedCase && <CaseDetailModal caseRecord={selectedCase} canRecordOutcome={identifiedAccess} onChange={setSelectedCase} onOutcomeRecorded={(update) => { setSelectedCase((current) => current ? { ...current, ...update } : current); setCases((current) => current.map((record) => record.id === selectedCase.id ? { ...record, ...update } : record)); }} onClose={() => setSelectedCase(null)} onSave={() => void updateCase()} />}
      {fhirCase && <FhirPreviewModal record={fhirCase} onClose={() => setFhirCase(null)} />}
    </div>
  );
}

function MetricCard({ label, value, detail, tone = "teal" }: { label: string; value: string | number; detail: string; tone?: "teal" | "amber" | "sky" | "rose" }) {
  const tones = { teal: "bg-[var(--zs-theme-primary-soft)] text-[var(--zs-theme-primary-strong)]", amber: "bg-[var(--zs-color-warning-soft)] text-[var(--zs-color-warning-text)]", sky: "bg-[var(--zs-theme-primary-soft)] text-[var(--zs-theme-primary-strong)]", rose: "bg-[var(--zs-color-danger-soft)] text-[var(--zs-color-danger-text)]" };
  return <div className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-5 shadow-[var(--zs-shadow-1)]"><div className="flex items-start justify-between gap-3"><p className="text-xs font-bold uppercase tracking-wide text-[var(--zs-theme-muted)]">{label}</p><span className={`rounded-md px-2 py-1 text-xs font-black ${tones[tone]}`}>●</span></div><p className="mt-4 text-3xl font-black tracking-tight">{value}</p><p className="mt-2 text-sm text-[var(--zs-theme-muted)]">{detail}</p></div>;
}

function AnalyticsPanel({ report, fieldTest, loading, onOpenReports, onOpenCases }: { report: ReportSummary | null; fieldTest: FieldTestReport | null; loading: boolean; onOpenReports: () => void; onOpenCases?: () => void }) {
  if (loading && !report) return <div className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-10 text-center text-sm text-[var(--zs-theme-muted)]">Loading analytics…</div>;
  const summary: ReportSummary["summary"] = report?.summary || { totalCases: 0, openCases: 0, completedCases: 0, completionRate: 0, totalDirectoryResources: 0, verifiedDirectoryResources: 0 };
  return <div className="space-y-6">
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4"><MetricCard label="Total Cases" value={showCount(summary.totalCases)} detail="All recorded service requests" /><MetricCard label="Open Cases" value={showCount(summary.openCases)} detail="New, active, or pending review" tone="amber" /><MetricCard label="Completion Rate" value={showRate(summary.completionRate)} detail="Closed as completed" tone="sky" /><MetricCard label="Directory Coverage" value={summary.totalDirectoryResources} detail={`${summary.verifiedDirectoryResources} verified imported resources`} tone="teal" /></div>
    <FieldTestCharts report={fieldTest} />
    <FieldTestTrendCharts history={fieldTest?.history || []} />
    <div className="grid gap-6 xl:grid-cols-[1.35fr_0.85fr]"><section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6"><div className="flex items-center justify-between"><div><h2 className="text-lg font-black">Case status distribution</h2><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">Live counts from referral records. Counts from 1 to 10 show as "&lt;11".</p></div>{onOpenCases && <button onClick={onOpenCases} className="text-sm font-bold text-[var(--zs-theme-primary-strong)]">Open cases →</button>}</div><div className="mt-7 space-y-4">{Object.entries(report?.byStatus || {}).length ? Object.entries(report?.byStatus || {}).map(([status, count]) => <div key={status} className="flex items-center gap-4"><div className="w-28 text-sm capitalize text-[var(--zs-theme-muted)]">{status.replace("_", " ")}</div><div className="h-3 flex-1 overflow-hidden rounded-full bg-[var(--zs-theme-surface-muted)]"><div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(8, summary.totalCases && count !== null ? (count / summary.totalCases) * 100 : 0)}%` }} /></div><div className="w-10 text-right text-sm font-black">{showCount(count)}</div></div>) : <p className="py-8 text-sm text-[var(--zs-theme-muted)]">No cases have been submitted yet. New client intake requests will appear here.</p>}</div></section><section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6"><h2 className="text-lg font-black">Event quality signals</h2><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">Event taxonomy captured across cases.</p><div className="mt-6 space-y-3">{report?.events.length ? report.events.map((event) => <div key={event.eventType} className="flex items-center justify-between rounded-lg bg-[var(--zs-theme-surface-muted)] px-3 py-3"><span className="text-xs font-bold text-[var(--zs-theme-muted)]">{event.eventType}</span><span className="text-sm font-black text-[var(--zs-theme-primary-strong)]">{showCount(event.count)}</span></div>) : <p className="py-8 text-sm text-[var(--zs-theme-muted)]">Events will appear as clients and staff interact with cases.</p>}</div><button onClick={onOpenReports} className="mt-6 w-full rounded-lg border border-brand px-4 py-2.5 text-sm font-bold text-[var(--zs-theme-primary-strong)] hover:bg-[var(--zs-theme-primary-soft)]">Open reports</button></section></div>
  </div>;
}

function FieldTestCharts({ report }: { report: FieldTestReport | null }) {
  const counts = Object.fromEntries((report?.events || []).map((event) => [event.eventType, event.count])) as Record<string, Count>;
  const count = (key: string): Count => (key in counts ? counts[key] : 0);
  const starts = count("guided_start");
  const completions = count("guided_completion");
  const dropoffs = count("guided_dropoff");
  // Rates come from the server, which hides any rate built on a suppressed count.
  const completionRate = report?.rates ? report.rates.completion : null;
  const dropoffRate = report?.rates ? report.rates.dropoff : null;
  const max = Math.max(starts ?? 0, completions ?? 0, dropoffs ?? 0, 1);
  const bars = [{ label: "Started", value: starts, color: "var(--zs-color-brand)" }, { label: "Completed", value: completions, color: "var(--zs-theme-primary)" }, { label: "Dropped off", value: dropoffs, color: "var(--zs-chart-2)" }];
  return <section aria-labelledby="field-test-chart-title" className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6">
    <div className="flex flex-wrap items-start justify-between gap-4"><div><h2 id="field-test-chart-title" className="text-lg font-black">Guided Access completion funnel</h2><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">Anonymous field-test events aggregated over the last {report?.periodDays || 30} days.</p></div><span className="rounded-full bg-[var(--zs-theme-surface-muted)] px-3 py-1.5 text-xs font-bold text-[var(--zs-theme-muted)]">Counts only · privacy-safe</span></div>
    <div className="mt-6 grid gap-8 lg:grid-cols-[1.15fr_0.85fr]">
      <div role="img" aria-label={`Guided Access funnel: ${showCount(starts)} started, ${showCount(completions)} completed, ${showCount(dropoffs)} dropped off`} className="space-y-4">
        {bars.map((bar) => <div key={bar.label} className="grid grid-cols-[92px_1fr_52px] items-center gap-3"><span className="text-sm font-semibold text-[var(--zs-theme-muted)]">{bar.label}</span><div className="h-8 overflow-hidden rounded-md bg-[var(--zs-theme-surface-muted)]"><div className="flex h-full items-center rounded-md px-3 text-xs font-black text-white transition-all" style={{ width: `${Math.max(bar.value ? 12 : 0, ((bar.value ?? 0) / max) * 100)}%`, background: bar.color }}>{bar.value ? `${bar.value}` : ""}</div></div><span className="text-right text-sm font-black text-[var(--zs-theme-text)]">{showCount(bar.value)}</span></div>)}
        <div className="mt-6 grid grid-cols-2 gap-3"><div className="rounded-lg bg-[var(--zs-theme-primary-soft)] p-4"><p className="text-xs font-bold uppercase tracking-wide text-[var(--zs-theme-primary-strong)]">Completion rate</p><p className="mt-2 text-2xl font-black text-[var(--zs-theme-primary-strong)]">{showRate(completionRate)}</p><p className="mt-1 text-xs text-[var(--zs-theme-primary-strong)]">Completed ÷ started</p></div><div className="rounded-lg bg-[var(--zs-color-warning-soft)] p-4"><p className="text-xs font-bold uppercase tracking-wide text-[var(--zs-color-warning-text)]">Drop-off rate</p><p className="mt-2 text-2xl font-black text-[var(--zs-color-warning-text)]">{showRate(dropoffRate)}</p><p className="mt-1 text-xs text-[var(--zs-color-warning-text)]">Dropped off ÷ started</p></div></div>
      </div>
      <div className="rounded-xl bg-[var(--zs-theme-surface-muted)] p-5"><h3 className="text-sm font-black text-[var(--zs-theme-text)]">Funnel interpretation</h3><svg viewBox="0 0 220 150" role="img" aria-label="Completion and drop-off rate comparison" className="mx-auto mt-3 h-40 w-full max-w-[260px]"><circle cx="110" cy="70" r="48" fill="none" stroke="var(--zs-color-border)" strokeWidth="16" /><circle cx="110" cy="70" r="48" fill="none" stroke="var(--zs-theme-primary)" strokeWidth="16" strokeDasharray={`${(completionRate ?? 0) * 3.02} 302`} strokeLinecap="round" transform="rotate(-90 110 70)" /><circle cx="110" cy="70" r="32" fill="none" stroke="var(--zs-chart-2)" strokeWidth="16" strokeDasharray={`${(dropoffRate ?? 0) * 2.01} 201`} strokeLinecap="round" transform="rotate(-90 110 70)" /><text x="110" y="66" textAnchor="middle" className="fill-[var(--zs-theme-text)] text-[22px] font-black">{completionRate === null ? "—" : `${completionRate}%`}</text><text x="110" y="84" textAnchor="middle" className="fill-[var(--zs-theme-muted)] text-[10px] font-bold">completed</text></svg><div className="space-y-2 text-xs text-[var(--zs-theme-muted)]"><p><span className="mr-2 inline-block h-2 w-2 rounded-full bg-[var(--zs-theme-primary)]" />Outer ring: completion rate</p><p><span className="mr-2 inline-block h-2 w-2 rounded-full bg-[var(--zs-color-warning-text)]" />Inner ring: drop-off rate</p><p className="pt-2 leading-5 text-[var(--zs-theme-muted)]">Use these rates to identify where guided entry needs clearer prompts or better resource handoffs. Counts from 1 to 10, and rates built on them, are suppressed to protect privacy.</p></div></div>
    </div>
  </section>;
}

function FieldTestTrendCharts({ history: reported }: { history: FieldTestReport["history"] }) {
  // Suppressed days (1–10 events) are drawn at zero; the note below says so.
  const history = reported.map((point) => ({ date: point.date, guidedStart: point.guidedStart ?? 0, guidedCompletion: point.guidedCompletion ?? 0, guidedDropoff: point.guidedDropoff ?? 0, completionRate: point.completionRate ?? 0, dropoffRate: point.dropoffRate ?? 0 }));
  const width = 760;
  const height = 250;
  const pad = { left: 42, right: 18, top: 22, bottom: 36 };
  const innerWidth = width - pad.left - pad.right;
  const innerHeight = height - pad.top - pad.bottom;
  const x = (index: number) => pad.left + (history.length > 1 ? (index / (history.length - 1)) * innerWidth : innerWidth / 2);
  const rateY = (value: number) => pad.top + ((100 - Math.max(0, Math.min(100, value))) / 100) * innerHeight;
  const maxCount = Math.max(...history.map((point) => Math.max(point.guidedStart, point.guidedCompletion, point.guidedDropoff)), 1);
  const countY = (value: number) => pad.top + ((maxCount - value) / maxCount) * innerHeight;
  const line = (values: number[], yScale: (value: number) => number) => values.map((value, index) => `${x(index).toFixed(1)},${yScale(value).toFixed(1)}`).join(" ");
  const label = (date: string) => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(`${date}T00:00:00Z`));
  const rateGrid = [0, 25, 50, 75, 100];
  const countGrid = [0, Math.ceil(maxCount / 2), maxCount];
  return <section aria-labelledby="field-test-trend-title" className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6">
    <div className="flex flex-wrap items-start justify-between gap-4"><div><h2 id="field-test-trend-title" className="text-lg font-black">Trend history</h2><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">Daily Guided Access changes across the last 30 days. Empty days remain visible so gaps are not hidden. Days with 1 to 10 events are suppressed and drawn at zero.</p></div><div className="flex flex-wrap gap-3 text-xs font-bold text-[var(--zs-theme-muted)]"><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-[var(--zs-theme-primary)]" />Completion rate</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-[var(--zs-color-warning-text)]" />Drop-off rate</span></div></div>
    {!history.length ? <p className="mt-8 rounded-lg bg-[var(--zs-theme-surface-muted)] p-8 text-center text-sm text-[var(--zs-theme-muted)]">Trend history will appear after the first field-test events are recorded.</p> : <div className="mt-6 grid gap-8 xl:grid-cols-2">
      <div><h3 className="mb-3 text-sm font-black text-[var(--zs-theme-text)]">Rate trend (%)</h3><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Daily completion and drop-off rate trend" className="h-auto w-full overflow-visible">{rateGrid.map((value) => <g key={value}><line x1={pad.left} x2={width - pad.right} y1={rateY(value)} y2={rateY(value)} stroke="var(--zs-color-border)" strokeDasharray="3 5" /><text x={pad.left - 10} y={rateY(value) + 4} textAnchor="end" className="fill-[var(--zs-theme-muted)] text-[11px]">{value}%</text></g>)}<polyline points={line(history.map((point) => point.completionRate), rateY)} fill="none" stroke="var(--zs-theme-primary)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /> <polyline points={line(history.map((point) => point.dropoffRate), rateY)} fill="none" stroke="var(--zs-chart-2)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />{history.map((point, index) => <g key={point.date}><circle cx={x(index)} cy={rateY(point.completionRate)} r="4" fill="var(--zs-theme-primary)"><title>{`${label(point.date)} completion: ${point.completionRate}%`}</title></circle><circle cx={x(index)} cy={rateY(point.dropoffRate)} r="4" fill="var(--zs-chart-2)"><title>{`${label(point.date)} drop-off: ${point.dropoffRate}%`}</title></circle></g>)}<text x={pad.left} y={height - 8} className="fill-[var(--zs-theme-muted)] text-[11px]">{label(history[0].date)}</text><text x={width - pad.right} y={height - 8} textAnchor="end" className="fill-[var(--zs-theme-muted)] text-[11px]">{label(history[history.length - 1].date)}</text></svg></div>
      <div><h3 className="mb-3 text-sm font-black text-[var(--zs-theme-text)]">Event volume</h3><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Daily Guided Access event volume trend" className="h-auto w-full overflow-visible">{countGrid.map((value) => <g key={value}><line x1={pad.left} x2={width - pad.right} y1={countY(value)} y2={countY(value)} stroke="var(--zs-color-border)" strokeDasharray="3 5" /><text x={pad.left - 10} y={countY(value) + 4} textAnchor="end" className="fill-[var(--zs-theme-muted)] text-[11px]">{value}</text></g>)}<polyline points={line(history.map((point) => point.guidedStart), countY)} fill="none" stroke="var(--zs-theme-primary)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /><polyline points={line(history.map((point) => point.guidedCompletion), countY)} fill="none" stroke="var(--zs-theme-primary)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /><polyline points={line(history.map((point) => point.guidedDropoff), countY)} fill="none" stroke="var(--zs-chart-2)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />{history.map((point, index) => <g key={point.date}><circle cx={x(index)} cy={countY(point.guidedStart)} r="3" fill="var(--zs-theme-primary)"><title>{`${label(point.date)} started: ${point.guidedStart}`}</title></circle><circle cx={x(index)} cy={countY(point.guidedCompletion)} r="3" fill="var(--zs-theme-primary)"><title>{`${label(point.date)} completed: ${point.guidedCompletion}`}</title></circle><circle cx={x(index)} cy={countY(point.guidedDropoff)} r="3" fill="var(--zs-chart-2)"><title>{`${label(point.date)} dropped off: ${point.guidedDropoff}`}</title></circle></g>)}<text x={pad.left} y={height - 8} className="fill-[var(--zs-theme-muted)] text-[11px]">{label(history[0].date)}</text><text x={width - pad.right} y={height - 8} textAnchor="end" className="fill-[var(--zs-theme-muted)] text-[11px]">{label(history[history.length - 1].date)}</text></svg><div className="mt-2 flex flex-wrap gap-3 text-xs font-bold text-[var(--zs-theme-muted)]"><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-brand" />Started</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-[var(--zs-theme-primary)]" />Completed</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-[var(--zs-color-warning-text)]" />Dropped off</span></div></div>
    </div>}
  </section>;
}

function FhirPreviewModal({ record, onClose }: { record: CaseRecord; onClose: () => void }) {
  const bundle = { resourceType: "Bundle", type: "collection", meta: { profile: ["https://zipshift.example/fhir/temporary-navigation-preview"] }, entry: [{ resource: { resourceType: "ServiceRequest", id: `zipshift-${record.caseNumber.toLowerCase()}`, status: record.status === "completed" || record.status === "closed" ? "completed" : "active", intent: "order", priority: record.priority === "urgent" ? "urgent" : record.priority === "high" ? "asap" : "routine", code: { text: record.serviceCategory }, subject: { reference: "Patient/pseudonymized" }, identifier: [{ system: "https://zipshift.example/case", value: record.caseNumber }] } }] };
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--zs-theme-text)]/60 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="max-h-[90vh] w-full max-w-2xl overflow-auto rounded-2xl bg-[var(--zs-theme-surface)] p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="fhir-preview-title"><div className="flex items-start justify-between gap-4"><div><p className="text-xs font-black uppercase tracking-wide text-[var(--zs-theme-primary-strong)]">Navigator interoperability</p><h2 id="fhir-preview-title" className="mt-1 text-xl font-black">FHIR-style preview · #{record.caseNumber}</h2><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">Preview only. No direct identifiers are included and nothing is transmitted.</p></div><button type="button" onClick={onClose} className="rounded-lg border border-[var(--zs-color-border)] px-3 py-1.5 text-sm font-bold text-[var(--zs-theme-muted)]" aria-label="Close FHIR preview">Close</button></div><pre className="mt-5 overflow-x-auto rounded-xl bg-[var(--zs-theme-hero)] p-4 text-xs leading-6 text-[var(--zs-theme-on-hero)]">{JSON.stringify(bundle, null, 2)}</pre><div className="mt-4 flex items-center gap-2 text-xs text-[var(--zs-theme-muted)]"><ShieldCheck size={14} className="text-brand" />Access is logged to the case event ledger.</div></section></div>;
}

function NavigatorPanel({ cases, loading, onAdvance, onSelect, onOpenFhir }: { cases: CaseRecord[]; loading: boolean; onAdvance: (record: CaseRecord) => void; onSelect: (record: CaseRecord) => void; onOpenFhir: (record: CaseRecord) => void }) {
  const [selectedCaseId, setSelectedCaseId] = useState("");
  const [quietHours, setQuietHours] = useState(false);
  const [message, setMessage] = useState("");
  const [chat, setChat] = useState<string[]>([]);
  const activeCase = cases.find((record) => record.id === selectedCaseId) || cases[0] || null;
  const stageLabels: Record<string, string> = { new: "Dispatched", in_progress: "Contact Attempted", pending: "Service Received", completed: "Closed", denied: "Closed", closed: "Closed" };
  const canned = ["Checking in—did you get to the place we discussed?", "Your appointment is tomorrow. Do you need a ride?", "We could not reach you. Please reply when you can."];
  const sendMessage = async (text: string) => {
    if (!activeCase || !text.trim()) return;
    try {
      await requestJson("/api/staff/navigator-events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ caseId: activeCase.id, eventType: "NAVIGATOR_MESSAGE_SENT", details: { channel: "secure_chat", queued: quietHours }, note: text.trim() }) });
      setChat((current) => [...current, text.trim()]); setMessage("");
    } catch { setChat((current) => [...current, "Message could not be logged."]); }
  };
  const toggleQuiet = async () => {
    const next = !quietHours;
    setQuietHours(next);
    if (activeCase) await requestJson("/api/staff/navigator-events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ caseId: activeCase.id, eventType: "NAVIGATOR_QUIET_HOURS_UPDATED", details: { enabled: next, window: "21:00-08:00" }, note: `Quiet hours ${next ? "enabled" : "disabled"}.` }) }).catch(() => undefined);
  };
  return <div className="space-y-6">
    <div className="grid gap-4 md:grid-cols-3"><MetricCard label="Active caseload" value={cases.filter((record) => !["completed", "closed", "denied"].includes(record.status)).length} detail="Open referrals in this workspace" /><MetricCard label="Service received" value={cases.filter((record) => record.status === "pending").length} detail="Ready for outcome confirmation" tone="sky" /><MetricCard label="Closed" value={cases.filter((record) => ["completed", "closed"].includes(record.status)).length} detail="Referral loop completed" /></div>
    <section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6"><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2"><UsersRound size={18} className="text-brand" /><h2 className="text-lg font-black">Navigator caseload</h2></div><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">Pseudonymized study and case identifiers only. No prescribing or clinical charting.</p></div><span className="rounded-full bg-[var(--zs-theme-primary-soft)] px-3 py-1.5 text-xs font-bold text-[var(--zs-theme-primary-strong)]">Scope: navigation + SDOH</span></div><div className="mt-5 overflow-x-auto"><table className="w-full min-w-[760px] text-left"><thead className="border-b border-[var(--zs-color-border)] text-xs uppercase tracking-wide text-[var(--zs-theme-muted)]"><tr><th className="px-3 py-3">Case ID</th><th className="px-3 py-3">Need</th><th className="px-3 py-3">Priority</th><th className="px-3 py-3">Stage</th><th className="px-3 py-3">Actions</th></tr></thead><tbody>{loading ? <tr><td colSpan={5} className="px-3 py-8 text-center text-sm text-[var(--zs-theme-muted)]">Loading caseload…</td></tr> : cases.length ? cases.map((record) => <tr key={record.id} className="border-b border-[var(--zs-color-border)] last:border-0"><td className="px-3 py-4"><button type="button" onClick={() => setSelectedCaseId(record.id)} className="font-black text-[var(--zs-theme-primary-strong)] hover:underline">#{record.caseNumber}</button><p className="mt-1 text-xs text-[var(--zs-theme-muted)]">Study ID view</p></td><td className="px-3 py-4 text-sm text-[var(--zs-theme-text)]">{record.serviceCategory}</td><td className="px-3 py-4"><span className={`rounded px-2 py-1 text-xs font-bold ${record.priority === "urgent" ? "bg-[var(--zs-color-danger-soft)] text-[var(--zs-color-danger-text)]" : "bg-[var(--zs-theme-surface-muted)] text-[var(--zs-theme-muted)]"}`}>{record.priority}</span></td><td className="px-3 py-4"><span className={`rounded px-2 py-1 text-xs font-bold ${statusClass(record.status)}`}>{stageLabels[record.status]}</span></td><td className="px-3 py-4"><div className="flex flex-wrap gap-2"><button type="button" onClick={() => onSelect(record)} className="rounded-lg border border-[var(--zs-color-border)] px-2.5 py-1.5 text-xs font-bold text-[var(--zs-theme-muted)]">Open case</button>{!["completed", "closed", "denied"].includes(record.status) && <button type="button" onClick={() => onAdvance(record)} className="rounded-lg bg-brand px-2.5 py-1.5 text-xs font-bold text-white">Advance stage</button>}<button type="button" onClick={() => onOpenFhir(record)} className="inline-flex items-center gap-1 rounded-lg border border-[color-mix(in_srgb,var(--zs-theme-primary)_35%,transparent)] px-2.5 py-1.5 text-xs font-bold text-[var(--zs-theme-primary-strong)]"><FileJson size={13} />FHIR preview</button></div></td></tr>) : <tr><td colSpan={5} className="px-3 py-8 text-center text-sm text-[var(--zs-theme-muted)]">No referrals are available in the current caseload.</td></tr>}</tbody></table></div></section>
    <div className="grid gap-6 xl:grid-cols-[1.15fr_.85fr]"><section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6"><div className="flex items-center gap-2"><MessageSquare size={18} className="text-brand" /><h2 className="text-lg font-black">Secure navigator chat</h2></div><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">{activeCase ? `Thread for #${activeCase.caseNumber}` : "Select a case to start a thread."}</p><div className="mt-4 min-h-28 space-y-2 rounded-lg bg-[var(--zs-theme-surface-muted)] p-3" aria-live="polite">{chat.length ? chat.map((item, index) => <p key={`${item}-${index}`} className="rounded-lg bg-[var(--zs-theme-surface)] p-2 text-sm text-[var(--zs-theme-text)]">{item}</p>) : <p className="text-sm text-[var(--zs-theme-muted)]">No messages in this session.</p>}</div><div className="mt-3 flex flex-wrap gap-2">{canned.map((item) => <button key={item} type="button" onClick={() => void sendMessage(item)} className="rounded-lg border border-[var(--zs-color-border)] px-2.5 py-2 text-xs font-bold text-[var(--zs-theme-muted)] hover:bg-[var(--zs-theme-surface-muted)]">{item}</button>)}</div><div className="mt-3 flex gap-2"><input value={message} onChange={(event) => setMessage(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void sendMessage(message); }} className="min-w-0 flex-1 rounded-lg border border-[var(--zs-color-border)] px-3 py-2 text-sm" placeholder="Write a secure check-in" aria-label="Secure navigator message" /><button type="button" onClick={() => void sendMessage(message)} className="inline-flex items-center gap-1 rounded-lg bg-brand px-3 py-2 text-sm font-bold text-white"><Send size={14} />Send</button></div></section><section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6"><div className="flex items-center gap-2"><ShieldCheck size={18} className="text-brand" /><h2 className="text-lg font-black">Communication controls</h2></div><label className="mt-5 flex items-start gap-3 rounded-lg bg-[var(--zs-theme-surface-muted)] p-3 text-sm text-[var(--zs-theme-text)]"><input type="checkbox" checked={quietHours} onChange={() => void toggleQuiet()} className="mt-0.5 accent-brand" /> <span><strong>Quiet hours</strong><br /><span className="text-xs text-[var(--zs-theme-muted)]">Queue messages and SMS from 9 PM to 8 AM.</span></span></label><p className="mt-4 text-xs leading-5 text-[var(--zs-theme-muted)]">All stage advances, chat sends, quiet-hours changes, and FHIR previews append to the case event ledger.</p></section></div>
  </div>;
}

function ResearchConsole({ studies, selectedStudyId, onStudyChange, config, participants, cases, loading, selectedParticipantId, onParticipantChange, assessments, onRefresh, onError, canEnroll = true }: { canEnroll?: boolean; studies: StudyRecord[]; selectedStudyId: string; onStudyChange: (value: string) => void; config: ResearchConfig | null; participants: ResearchParticipant[]; cases: CaseRecord[]; loading: boolean; selectedParticipantId: string; onParticipantChange: (value: string) => void; assessments: ResearchAssessment[]; onRefresh: () => void; onError: (message: string | null) => void }) {
  const [saving, setSaving] = useState(false);
  const [instrument, setInstrument] = useState<"phq9" | "prapare">("phq9");
  const [phq, setPhq] = useState<number[]>(Array(9).fill(0));
  const [prapare, setPrapare] = useState("{\n  \"housing\": \"\",\n  \"food\": \"\",\n  \"transportation\": \"\"\n}");
  const enrolledCaseIds = new Set(participants.map((participant) => participant.caseNumber).filter(Boolean));
  const selectedParticipant = participants.find((participant) => participant.id === selectedParticipantId) || null;
  const enroll = async (caseId: string) => { setSaving(true); onError(null); try { await requestJson(`/api/research/studies/${selectedStudyId}/participant-controls`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ caseId }) }); onRefresh(); } catch (err) { onError(err instanceof Error ? err.message : "Unable to enroll participant."); } finally { setSaving(false); } };
  const withdraw = async (participantId: string) => { if (!window.confirm("Withdraw this participant from active research views? Existing assessment records will be marked withdrawn.")) return; setSaving(true); try { await requestJson(`/api/research/participant-controls/${participantId}/withdraw`, { method: "POST" }); onRefresh(); } catch (err) { onError(err instanceof Error ? err.message : "Unable to withdraw participant."); } finally { setSaving(false); } };
  const retention = async (participantId: string, retentionUntil: number | null) => { setSaving(true); try { await requestJson(`/api/research/participant-controls/${participantId}/retention`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ retentionUntil }) }); onRefresh(); } catch (err) { onError(err instanceof Error ? err.message : "Unable to update retention control."); } finally { setSaving(false); } };
  const saveAssessment = async (event: React.FormEvent) => { event.preventDefault(); if (!selectedParticipant) return; setSaving(true); onError(null); try { const responses = instrument === "phq9" ? Object.fromEntries(phq.map((value, index) => [`q${index + 1}`, value])) : JSON.parse(prapare); await requestJson(`/api/research/participant-controls/${selectedParticipant.id}/assessments`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ instrumentKey: instrument, responses }) }); onRefresh(); onParticipantChange(selectedParticipant.id); } catch (err) { onError(err instanceof Error ? err.message : "Unable to record the assessment. Check the PRAPARE JSON."); } finally { setSaving(false); } };
  if (!selectedStudyId && !loading) return <section className="rounded-xl border border-dashed border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-8 text-center"><FlaskConical className="mx-auto text-brand" /><h2 className="mt-3 text-lg font-black">No study is available</h2><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">An administrator must create a study and assign this researcher before participant enrollment can begin.</p></section>;
  return <div className="space-y-6"><section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6"><div className="flex flex-wrap items-end justify-between gap-4"><div><div className="flex items-center gap-2"><FlaskConical size={18} className="text-brand" /><h2 className="text-lg font-black">Study enrollment & measures</h2></div><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">Versioned, consent-gated research tools using pseudonymized study IDs.</p></div><div className="flex flex-wrap gap-2"><select value={selectedStudyId} onChange={(event) => onStudyChange(event.target.value)} className="rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] px-3 py-2 text-sm font-bold" aria-label="Select research study">{studies.map((study) => <option key={study.id} value={study.id}>{study.title} · {study.status}</option>)}</select>{selectedStudyId && <ExportApprovalPanel exportType="research-study-csv" scopeId={selectedStudyId} title="Pseudonymous study CSV" />}</div></div><div className="mt-5 grid gap-3 md:grid-cols-4"><MetricCard label="Enrolled" value={participants.filter((participant) => participant.enrollmentStatus === "enrolled").length} detail="Active participant controls" /><MetricCard label="Withdrawn" value={participants.filter((participant) => participant.enrollmentStatus === "withdrawn").length} detail="Excluded from active views" tone="amber" /><MetricCard label="Assessments" value={participants.reduce((sum, participant) => sum + participant.assessmentCount, 0)} detail="Completed measure records" tone="sky" /><MetricCard label="Active measures" value={config?.instruments.filter((item) => item.status === "active").length || 0} detail="Versioned instrument definitions" /></div></section><div className="grid gap-6 xl:grid-cols-[1.05fr_.95fr]"><section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6"><div className="flex items-center gap-2"><ClipboardCheck size={18} className="text-brand" /><h3 className="text-lg font-black">Participant controls</h3></div><p className="mt-1 text-xs leading-5 text-[var(--zs-theme-muted)]">Enrollment requires an active granted consent. Direct names and emails are not shown.</p><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[720px] text-left"><thead className="border-b border-[var(--zs-color-border)] text-xs uppercase tracking-wide text-[var(--zs-theme-muted)]"><tr><th className="px-2 py-3">Study ID</th>{canEnroll && <th className="px-2 py-3">Case</th>}<th className="px-2 py-3">Status</th><th className="px-2 py-3">Retention</th><th className="px-2 py-3">Actions</th></tr></thead><tbody>{participants.length ? participants.map((participant) => <tr key={participant.id} className="border-b border-[var(--zs-color-border)] last:border-0"><td className="px-2 py-3"><button type="button" onClick={() => onParticipantChange(participant.id)} className="font-mono text-sm font-black text-[var(--zs-theme-primary-strong)] hover:underline">{participant.pseudonym}</button><p className="text-xs text-[var(--zs-theme-muted)]">{participant.assessmentCount} measures</p></td>{canEnroll && <td className="px-2 py-3 text-sm text-[var(--zs-theme-muted)]">{participant.caseNumber ? `#${participant.caseNumber}` : "—"}</td>}<td className="px-2 py-3"><span className={`rounded px-2 py-1 text-xs font-bold ${participant.enrollmentStatus === "enrolled" ? "bg-[var(--zs-color-success-soft)] text-[var(--zs-color-success-text)]" : "bg-[var(--zs-color-warning-soft)] text-[var(--zs-color-warning-text)]"}`}>{participant.enrollmentStatus}</span></td><td className="px-2 py-3 text-xs text-[var(--zs-theme-muted)]">{participant.retentionUntil ? formatDate(participant.retentionUntil) : "Not set"}</td><td className="px-2 py-3"><div className="flex flex-wrap gap-2">{participant.enrollmentStatus === "enrolled" && <><button type="button" disabled={saving} onClick={() => void retention(participant.id, Date.now() + 730 * 24 * 60 * 60 * 1000)} className="rounded border border-[var(--zs-color-border)] px-2 py-1 text-xs font-bold text-[var(--zs-theme-muted)]">Retain 24 mo</button><button type="button" disabled={saving} onClick={() => void withdraw(participant.id)} className="rounded border border-[color-mix(in_srgb,var(--zs-color-danger)_35%,transparent)] px-2 py-1 text-xs font-bold text-[var(--zs-color-danger-text)]">Withdraw</button></>}</div></td></tr>) : <tr><td colSpan={canEnroll ? 5 : 4} className="px-2 py-8 text-center text-sm text-[var(--zs-theme-muted)]">No participants enrolled yet.</td></tr>}</tbody></table></div>{canEnroll ? <div className="mt-5 border-t border-[var(--zs-color-border)] pt-4"><h4 className="font-black">Enroll a study-linked case</h4><div className="mt-3 flex flex-wrap gap-2"><select disabled={saving} defaultValue="" id="research-case-enroll" className="min-w-[230px] flex-1 rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] px-3 py-2 text-sm"><option value="">Select consented case</option>{cases.filter((record) => !enrolledCaseIds.has(record.caseNumber)).map((record) => <option key={record.id} value={record.id}>#{record.caseNumber} · {record.serviceCategory}</option>)}</select><button type="button" disabled={saving || !cases.length} onClick={() => { const select = document.getElementById("research-case-enroll") as HTMLSelectElement | null; if (select?.value) void enroll(select.value); }} className="rounded-lg bg-brand px-3 py-2 text-sm font-bold text-white disabled:opacity-50">Enroll</button></div></div> : <p className="mt-5 border-t border-[var(--zs-color-border)] pt-4 text-xs leading-5 text-[var(--zs-theme-muted)]">Enrollment is done by administrators or care-team staff, who can see the consented referral. Researchers work with study IDs only.</p>}</section><section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6"><div className="flex items-center gap-2"><ClipboardList size={18} className="text-brand" /><h3 className="text-lg font-black">Assessment collection</h3></div>{selectedParticipant ? <><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">Recording for <strong className="font-mono text-[var(--zs-theme-primary-strong)]">{selectedParticipant.pseudonym}</strong>. This is research data collection, not diagnosis or clinical charting.</p><form onSubmit={saveAssessment} className="mt-4 space-y-3"><select value={instrument} onChange={(event) => setInstrument(event.target.value as "phq9" | "prapare")} className="w-full rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] px-3 py-2 text-sm font-bold"><option value="phq9">PHQ-9 · version 2.0</option><option value="prapare">PRAPARE-aligned SDOH profile · version 1.0</option></select>{instrument === "phq9" ? <div className="grid gap-2 sm:grid-cols-2">{phq.map((value, index) => <label key={index} className="text-xs font-bold text-[var(--zs-theme-muted)]">Item {index + 1}<select value={value} onChange={(event) => setPhq((current) => current.map((item, itemIndex) => itemIndex === index ? Number(event.target.value) : item))} className="mt-1 w-full rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] px-2 py-2 text-sm"><option value={0}>0 · Not at all</option><option value={1}>1 · Several days</option><option value={2}>2 · More than half</option><option value={3}>3 · Nearly every day</option></select></label>)}</div> : <textarea value={prapare} onChange={(event) => setPrapare(event.target.value)} rows={7} className="w-full rounded-lg border border-[var(--zs-color-border)] p-3 font-mono text-xs" aria-label="PRAPARE response JSON" />}{instrument === "phq9" && phq[8] > 0 && <div className="rounded-lg border border-[color-mix(in_srgb,var(--zs-color-warning-text)_35%,transparent)] bg-[var(--zs-color-warning-soft)] p-3 text-xs leading-5 text-[var(--zs-color-warning-text)]" role="alert">Item 9 is positive. Follow the existing safety and 988 workflow; this research form does not assess or diagnose.</div>}<button disabled={saving} className="rounded-lg bg-brand px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{saving ? "Saving…" : "Record measure"}</button></form><div className="mt-5 border-t border-[var(--zs-color-border)] pt-4"><h4 className="font-black">Measure history</h4>{assessments.length ? <div className="mt-2 space-y-2">{assessments.map((assessment) => <div key={assessment.id} className="flex items-center justify-between rounded-lg bg-[var(--zs-theme-surface-muted)] px-3 py-2 text-xs"><span className="font-bold uppercase text-[var(--zs-theme-muted)]">{assessment.instrumentKey} · v{assessment.instrumentVersion}</span><span className="text-[var(--zs-theme-muted)]">Score {assessment.score ?? "—"} · {formatDate(assessment.createdAt)}</span></div>)}</div> : <p className="mt-2 text-sm text-[var(--zs-theme-muted)]">No measures recorded for this participant.</p>}</div></> : <div className="mt-6 rounded-lg border border-dashed border-[var(--zs-color-border)] p-6 text-center text-sm text-[var(--zs-theme-muted)]">Select a Study ID to collect or review measures.</div>}</section></div>{selectedParticipant && <ResearchTimelineCharts participant={selectedParticipant} assessments={assessments} />}<section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6"><div className="flex items-center gap-2"><FileJson size={18} className="text-brand" /><h3 className="text-lg font-black">Active study governance</h3></div><div className="mt-4 grid gap-3 md:grid-cols-3"><div className="rounded-lg bg-[var(--zs-theme-surface-muted)] p-3"><p className="text-xs font-bold uppercase tracking-wide text-[var(--zs-theme-muted)]">Protocol</p><p className="mt-1 text-sm font-black">{config?.protocols[0] ? `${config.protocols[0].title} · v${config.protocols[0].version}` : "No active protocol"}</p></div><div className="rounded-lg bg-[var(--zs-theme-surface-muted)] p-3"><p className="text-xs font-bold uppercase tracking-wide text-[var(--zs-theme-muted)]">Consent versions</p><p className="mt-1 text-sm font-black">{config?.consentDocuments.length || 0} active language/version records</p></div><div className="rounded-lg bg-[var(--zs-theme-surface-muted)] p-3"><p className="text-xs font-bold uppercase tracking-wide text-[var(--zs-theme-muted)]">Data dictionary</p><p className="mt-1 text-sm font-black">{config?.dictionaries.filter((item) => item.status === "active").length || 0} active version(s)</p></div></div><p className="mt-4 flex items-center gap-2 text-xs text-[var(--zs-theme-muted)]"><ShieldCheck size={14} className="text-brand" />Study access and every enrollment, assessment, withdrawal, retention, and export action are role-gated and appended to the audit timeline.</p></section></div>;
}

function ResearchTimelineCharts({ participant, assessments }: { participant: ResearchParticipant; assessments: ResearchAssessment[] }) {
  const points = assessments.slice().sort((a, b) => a.createdAt - b.createdAt);
  const maxScore = Math.max(1, ...points.map((item) => item.score || 0));
  const retention = participant.retentionUntil ? Math.max(0, participant.retentionUntil - Date.now()) : 0;
  const retentionDays = Math.round(retention / (24 * 60 * 60 * 1000));
  const [exporting, setExporting] = useState(false);
  const exportCharts = async () => {
    setExporting(true);
    const safePseudonym = escapeXml(participant.pseudonym);
    const scoreNodes = points.map((point, index) => {
      const x = points.length === 1 ? 330 : 44 + (index * 560) / (points.length - 1);
      const y = 140 - ((point.score || 0) / maxScore) * 108;
      return `<circle cx="${x}" cy="${y}" r="7" fill="var(--zs-theme-primary)"/><text x="${x}" y="158" text-anchor="middle" font-size="10" fill="var(--zs-theme-muted)">${escapeXml(formatDate(point.createdAt).slice(0, 6))}</text>`;
    }).join("");
    const scoreLine = points.map((point, index) => {
      const x = points.length === 1 ? 330 : 44 + (index * 560) / (points.length - 1);
      const y = 140 - ((point.score || 0) / maxScore) * 108;
      return `${x},${y}`;
    }).join(" ");
    const scoreSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="260" viewBox="0 0 760 260"><rect width="760" height="260" fill="var(--zs-theme-on-primary)"/><text x="40" y="34" font-family="Arial,sans-serif" font-size="20" font-weight="700" fill="var(--zs-theme-text)">ZipShift participant assessment timeline</text><text x="40" y="57" font-family="Arial,sans-serif" font-size="13" fill="var(--zs-theme-muted)">Pseudonym: ${safePseudonym} · ${points.length} completed measures</text><line x1="56" y1="210" x2="720" y2="210" stroke="var(--zs-color-border)"/><line x1="56" y1="88" x2="56" y2="210" stroke="var(--zs-color-border)"/>${points.length ? `<polyline fill="none" stroke="var(--zs-theme-primary)" stroke-width="4" points="${scoreLine}" transform="translate(12,70)"/>` : ""}<g transform="translate(12,70)">${scoreNodes}</g><text x="56" y="238" font-family="Arial,sans-serif" font-size="11" fill="var(--zs-theme-muted)">Exported ${escapeXml(new Date().toLocaleDateString())} · direct identifiers excluded</text></svg>`;
    const retentionLabel = participant.retentionUntil ? `Until ${escapeXml(formatDate(participant.retentionUntil))}` : "No retention deadline set";
    const retentionWidth = participant.retentionUntil ? Math.min(610, Math.max(24, retentionDays / 7.3 * 610)) : 24;
    const retentionSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="260" viewBox="0 0 760 260"><rect width="760" height="260" fill="var(--zs-theme-on-primary)"/><text x="40" y="34" font-family="Arial,sans-serif" font-size="20" font-weight="700" fill="var(--zs-theme-text)">ZipShift participant retention horizon</text><text x="40" y="57" font-family="Arial,sans-serif" font-size="13" fill="var(--zs-theme-muted)">Pseudonym: ${safePseudonym}</text><text x="40" y="122" font-family="Arial,sans-serif" font-size="42" font-weight="700" fill="var(--zs-theme-text)">${participant.retentionUntil ? `${retentionDays}d` : "—"}</text><text x="40" y="150" font-family="Arial,sans-serif" font-size="15" fill="var(--zs-theme-muted)">${retentionLabel}</text><rect x="40" y="180" width="650" height="18" rx="9" fill="var(--zs-color-border)"/><rect x="40" y="180" width="${retentionWidth}" height="18" rx="9" fill="var(--zs-theme-primary)"/><text x="40" y="232" font-family="Arial,sans-serif" font-size="11" fill="var(--zs-theme-muted)">Reminder windows begin 30 days before retention deadlines · direct identifiers excluded</text></svg>`;
    downloadHighResolutionPng(scoreSvg, `zipshift-${participant.pseudonym}-assessment-timeline.png`, 760, 260);
    await new Promise((resolve) => window.setTimeout(resolve, 120));
    downloadHighResolutionPng(retentionSvg, `zipshift-${participant.pseudonym}-retention-horizon.png`, 760, 260);
    window.setTimeout(() => setExporting(false), 500);
  };
  return <section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6"><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2"><BarChart3 size={18} className="text-brand" /><h3 className="text-lg font-black">Participant timeline</h3></div><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">Completion history and retention horizon for <span className="font-mono font-bold text-[var(--zs-theme-primary-strong)]">{participant.pseudonym}</span>. Direct identifiers are excluded.</p></div><div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-[var(--zs-theme-primary-soft)] px-3 py-1.5 text-xs font-bold text-[var(--zs-theme-primary-strong)]">{points.length} completed measure{points.length === 1 ? "" : "s"}</span><button type="button" onClick={() => void exportCharts()} disabled={exporting} className="inline-flex items-center gap-2 rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] px-3 py-2 text-xs font-black text-[var(--zs-theme-primary-strong)] hover:bg-[var(--zs-theme-primary-soft)] disabled:cursor-wait disabled:opacity-60" title="Download both charts as 3x PNG images"><ImageDown size={15} />{exporting ? "Preparing images…" : "Export high-res PNGs"}</button></div></div><div className="mt-5 grid gap-4 lg:grid-cols-[1.4fr_.6fr]"><div className="rounded-xl bg-[var(--zs-theme-surface-muted)] p-4"><div className="flex items-center justify-between"><p className="text-xs font-black uppercase tracking-wide text-[var(--zs-theme-muted)]">Assessment scores over time</p><span className="text-[11px] text-[var(--zs-theme-muted)]">relative scale</span></div>{points.length ? <svg viewBox="0 0 640 170" className="mt-3 h-44 w-full" role="img" aria-label="Participant assessment completion and score timeline"><line x1="36" y1="140" x2="620" y2="140" stroke="var(--zs-color-border)" /><line x1="36" y1="20" x2="36" y2="140" stroke="var(--zs-color-border)" />{points.map((point, index) => { const x = points.length === 1 ? 330 : 44 + (index * 560) / (points.length - 1); const y = 140 - ((point.score || 0) / maxScore) * 108; return <g key={point.id}><circle cx={x} cy={y} r="6" fill="var(--zs-theme-primary)" /><text x={x} y="158" textAnchor="middle" fontSize="10" fill="var(--zs-theme-muted)">{formatDate(point.createdAt).slice(0, 6)}</text></g>; })}<polyline fill="none" stroke="var(--zs-theme-primary)" strokeWidth="3" points={points.map((point, index) => { const x = points.length === 1 ? 330 : 44 + (index * 560) / (points.length - 1); const y = 140 - ((point.score || 0) / maxScore) * 108; return `${x},${y}`; }).join(" ")} /></svg> : <p className="py-12 text-center text-sm text-[var(--zs-theme-muted)]">Record an assessment to begin the timeline.</p>}</div><div className="rounded-xl border border-[var(--zs-color-border)] p-4"><p className="text-xs font-black uppercase tracking-wide text-[var(--zs-theme-muted)]">Retention control</p><p className="mt-4 text-3xl font-black text-[var(--zs-theme-text)]">{participant.retentionUntil ? `${retentionDays}d` : "—"}</p><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">{participant.retentionUntil ? `Until ${formatDate(participant.retentionUntil)}` : "No retention deadline set"}</p><div className="mt-5 h-2 overflow-hidden rounded-full bg-[var(--zs-theme-surface-muted)]"><div className={`h-full rounded-full ${retentionDays > 30 ? "bg-brand" : "bg-[var(--zs-color-warning-text)]"}`} style={{ width: `${Math.min(100, Math.max(4, retentionDays / 7.3))}%` }} /></div><p className="mt-4 text-xs leading-5 text-[var(--zs-theme-muted)]">Reminder windows are generated 30 days before retention deadlines. Withdrawn participants remain excluded from active research exports.</p></div></div></section>;
}
function CasesPanel({ cases, loading, filter, onFilter, onSelect, onOpenYellowBook }: { cases: CaseRecord[]; loading: boolean; filter: string; onFilter: (value: string) => void; onSelect: (record: CaseRecord) => void; onOpenYellowBook: (record: CaseRecord) => void }) {
  return <div className="space-y-5"><div className="grid gap-4 md:grid-cols-4"><MetricCard label="Open Cases" value={cases.filter((item) => ["new", "in_progress", "pending"].includes(item.status)).length} detail="In this filtered view" tone="amber" /><MetricCard label="In Progress" value={cases.filter((item) => item.status === "in_progress").length} detail="Active service coordination" tone="sky" /><MetricCard label="Completed" value={cases.filter((item) => item.status === "completed").length} detail="Verified outcomes" /><MetricCard label="Urgent" value={cases.filter((item) => item.priority === "urgent").length} detail="Needs immediate attention" tone="rose" /></div><section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)]"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--zs-color-border)] p-5"><div><h2 className="text-lg font-black">Case registry</h2><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">Select a case to update its status and resolution notes.</p></div><label className="flex items-center gap-2 text-sm font-semibold text-[var(--zs-theme-muted)]">Status<select value={filter} onChange={(event) => onFilter(event.target.value)} className="rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] px-3 py-2 outline-none focus:border-brand"><option value="all">All statuses</option>{STATUS_OPTIONS.map((status) => <option key={status} value={status}>{status.replace("_", " ")}</option>)}</select></label></div><div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left"><thead className="border-b border-[var(--zs-color-border)] text-xs uppercase tracking-wide text-[var(--zs-theme-muted)]"><tr><th className="px-5 py-4">Case ID</th><th className="px-5 py-4">Client</th><th className="px-5 py-4">Service type</th><th className="px-5 py-4">Priority</th><th className="px-5 py-4">Status</th><th className="px-5 py-4">Created</th><th className="px-5 py-4">Action</th></tr></thead><tbody>{loading ? <tr><td colSpan={7} className="px-5 py-10 text-center text-sm text-[var(--zs-theme-muted)]">Loading cases…</td></tr> : cases.length ? cases.map((record) => <tr key={record.id} className="border-b border-[var(--zs-color-border)] last:border-0 hover:bg-[var(--zs-theme-surface-muted)]"><td className="px-5 py-4 text-sm font-black text-[var(--zs-theme-primary-strong)]">{record.caseNumber}</td><td className="px-5 py-4"><div className="text-sm font-bold">{record.clientName}</div><div className="mt-1 text-xs text-[var(--zs-theme-muted)]">{record.clientEmail || "Anonymous service request"}</div></td><td className="px-5 py-4 text-sm text-[var(--zs-theme-muted)]">{record.serviceCategory}</td><td className="px-5 py-4"><span className={`rounded px-2 py-1 text-xs font-bold ${record.priority === "urgent" ? "bg-[var(--zs-color-danger-soft)] text-[var(--zs-color-danger-text)]" : record.priority === "high" ? "bg-[var(--zs-color-warning-soft)] text-[var(--zs-color-warning-text)]" : "bg-[var(--zs-theme-surface-muted)] text-[var(--zs-theme-muted)]"}`}>{record.priority}</span></td><td className="px-5 py-4"><span className={`rounded px-2 py-1 text-xs font-bold ${statusClass(record.status)}`}>{record.status.replace("_", " ")}</span></td><td className="px-5 py-4 text-sm text-[var(--zs-theme-muted)]">{formatDate(record.createdAt)}</td><td className="px-5 py-4"><div className="flex items-center gap-3"><button onClick={() => onSelect({ ...record })} className="text-sm font-black text-[var(--zs-theme-primary-strong)] hover:underline">View</button><button onClick={() => onOpenYellowBook(record)} className="text-sm font-black text-[var(--zs-theme-text)] hover:underline">YellowBook</button></div></td></tr>) : <tr><td colSpan={7} className="px-5 py-12 text-center"><p className="font-bold text-[var(--zs-theme-text)]">No cases match this view.</p><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">Client intake submissions will create secure case records automatically.</p></td></tr>}</tbody></table></div></section></div>;
}

function YellowBookLauncher({ cases, loading, onOpen }: { cases: CaseRecord[]; loading: boolean; onOpen: (record: CaseRecord) => void }) {
  return <section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6"><div className="flex items-start justify-between gap-4"><div><p className="text-xs font-black uppercase tracking-[0.16em] text-[var(--zs-theme-primary-strong)]">Case-linked encounter</p><h2 className="mt-2 text-xl font-black">Open a YellowBook record</h2><p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--zs-theme-muted)]">Select a live case to start a protected Ceramic-style encounter. The workspace saves to the case event ledger and supports pause-safe continuation.</p></div><div className="rounded-xl bg-[var(--zs-theme-primary-soft)] px-4 py-3 text-center"><div className="text-2xl font-black text-[var(--zs-theme-primary-strong)]">{cases.length}</div><div className="text-[11px] font-bold uppercase tracking-wide text-[var(--zs-theme-muted)]">available cases</div></div></div><div className="mt-6 divide-y divide-[var(--zs-color-border)] rounded-xl border border-[var(--zs-color-border)]">{loading ? <div className="p-6 text-center text-sm text-[var(--zs-theme-muted)]">Loading cases…</div> : cases.length ? cases.map((record) => <div key={record.id} className="flex flex-wrap items-center justify-between gap-4 p-4"><div><p className="text-sm font-black text-[var(--zs-theme-primary-strong)]">{record.caseNumber}</p><p className="mt-1 text-sm font-bold text-[var(--zs-theme-text)]">{record.clientName}</p><p className="mt-1 text-xs text-[var(--zs-theme-muted)]">{record.serviceCategory} · {record.status.replace("_", " ")} · {record.priority} priority</p></div><button onClick={() => onOpen(record)} className="rounded-lg bg-brand px-4 py-2.5 text-sm font-black text-white hover:bg-[var(--zs-theme-primary)]">Open YellowBook</button></div>) : <div className="p-8 text-center"><p className="font-bold text-[var(--zs-theme-text)]">No cases are available.</p><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">Submit a client intake or open the Cases tab to confirm the case registry.</p></div>}</div></section>;
}

function DirectoryPanel({ resources, loading, search, onSearch, onSubmit }: { resources: DirectoryResource[]; loading: boolean; search: string; onSearch: (value: string) => void; onSubmit: () => void }) {
  return <section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)]"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--zs-color-border)] p-5"><div><h2 className="text-lg font-black">Imported service directory</h2><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">30 records supplied in the attached directory are preserved with source identifiers.</p></div><form onSubmit={(event) => { event.preventDefault(); onSubmit(); }} className="flex gap-2"><input value={search} onChange={(event) => onSearch(event.target.value)} className="w-56 rounded-lg border border-[var(--zs-color-border)] px-3 py-2 text-sm outline-none focus:border-brand" placeholder="Search service or city" /><button className="rounded-lg bg-brand px-4 py-2 text-sm font-bold text-white">Search</button></form></div><div className="overflow-x-auto"><table className="w-full min-w-[800px] text-left"><thead className="border-b border-[var(--zs-color-border)] text-xs uppercase tracking-wide text-[var(--zs-theme-muted)]"><tr><th className="px-5 py-4">Provider</th><th className="px-5 py-4">Category</th><th className="px-5 py-4">City</th><th className="px-5 py-4">Verification</th><th className="px-5 py-4">Contact</th></tr></thead><tbody>{loading ? <tr><td colSpan={6} className="px-5 py-10 text-center text-sm text-[var(--zs-theme-muted)]">Loading directory…</td></tr> : resources.map((resource) => <tr key={resource.id} className="border-b border-[var(--zs-color-border)] last:border-0"><td className="px-5 py-4"><div className="text-sm font-bold">{resource.name}</div><div className="mt-1 text-xs text-[var(--zs-theme-muted)]">{resource.address}</div></td><td className="px-5 py-4 text-sm text-[var(--zs-theme-muted)]">{resource.category}</td><td className="px-5 py-4 text-sm text-[var(--zs-theme-muted)]">{resource.city}</td><td className="px-5 py-4"><span className={`rounded px-2 py-1 text-xs font-bold ${resource.verified ? "bg-[var(--zs-color-success-soft)] text-[var(--zs-color-success-text)]" : "bg-[var(--zs-color-warning-soft)] text-[var(--zs-color-warning-text)]"}`}>{resource.verified ? "Verified" : "Needs review"}</span></td><td className="px-5 py-4 text-sm text-[var(--zs-theme-muted)]">{resource.phone || "—"}</td></tr>)}</tbody></table></div></section>;
}

function ReportsPanel({ report, zipDemand, loading, canExportCases }: { report: ReportSummary | null; zipDemand: ZipDemandReport | null; loading: boolean; canExportCases: boolean }) {
  const summary: ReportSummary["summary"] = report?.summary || { totalCases: 0, openCases: 0, completedCases: 0, completionRate: 0, totalDirectoryResources: 0, verifiedDirectoryResources: 0 };
  return <div className="space-y-6"><div className="flex flex-wrap items-end justify-between gap-4"><div><h2 className="text-xl font-black">Outcome & Compliance Reports</h2><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">Exports contain live records only; no synthetic report rows are generated.</p></div>{!canExportCases && <p className="max-w-xs text-xs text-[var(--zs-theme-muted)]">Identified case exports are limited to administrators and care-team staff. Use the Access outcomes aggregate CSV.</p>}</div>{canExportCases && <ExportApprovalPanel exportType="case-report-csv" />}<div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4"><MetricCard label="Tracked Cases" value={showCount(summary.totalCases)} detail="Total secure case records" /><MetricCard label="Successful Access" value={showRate(summary.completionRate)} detail="Completed case share" tone="teal" /><MetricCard label="Open Reviews" value={showCount(summary.openCases)} detail="New, pending, or active" tone="amber" /><MetricCard label="Directory Coverage" value={summary.totalDirectoryResources} detail={`${summary.verifiedDirectoryResources} verified listings`} tone="sky" /></div><div className="grid gap-6 xl:grid-cols-[0.95fr_1.05fr]"><section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6"><h3 className="text-lg font-black">Report scope</h3><div className="mt-5 space-y-3 text-sm text-[var(--zs-theme-muted)]"><label className="flex items-center gap-3 rounded-lg bg-[var(--zs-theme-surface-muted)] px-3 py-3"><input type="checkbox" defaultChecked className="accent-brand" />Case outcomes and status changes</label><label className="flex items-center gap-3 rounded-lg bg-[var(--zs-theme-surface-muted)] px-3 py-3"><input type="checkbox" defaultChecked className="accent-brand" />Navigation and contact events</label><label className="flex items-center gap-3 rounded-lg bg-[var(--zs-theme-surface-muted)] px-3 py-3"><input type="checkbox" defaultChecked className="accent-brand" />Directory coverage and verification</label></div><p className="mt-5 text-xs leading-5 text-[var(--zs-theme-muted)]">Exports are logged to the reports ledger and respect the active staff role.</p></section><section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6"><h3 className="text-lg font-black">Recent event signals</h3><div className="mt-5 divide-y divide-[var(--zs-color-border)]">{loading ? <p className="py-6 text-sm text-[var(--zs-theme-muted)]">Loading report signals…</p> : report?.events.length ? report.events.map((event) => <div key={event.eventType} className="flex items-center justify-between py-3"><span className="text-sm font-semibold text-[var(--zs-theme-muted)]">{event.eventType}</span><span className="rounded bg-[var(--zs-theme-primary-soft)] px-2 py-1 text-xs font-black text-[var(--zs-theme-primary-strong)]">{showCount(event.count)}</span></div>) : <p className="py-6 text-sm text-[var(--zs-theme-muted)]">No captured events yet.</p>}</div></section></div><section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6"><div className="flex flex-wrap items-start justify-between gap-4"><div><h3 className="text-lg font-black">Covered-ZIP demand trends</h3><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">Aggregated service-search demand for prevention planning over the past {zipDemand?.periodDays || 90} days.</p></div><span className="rounded bg-[var(--zs-theme-surface-muted)] px-3 py-1.5 text-xs font-bold text-[var(--zs-theme-muted)]">Minimum cohort: {zipDemand?.minimumCohort || 11}</span></div><div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{zipDemand?.demand.length ? zipDemand.demand.map((item) => <div key={item.zipCode} className="rounded-lg bg-[var(--zs-theme-surface-muted)] px-4 py-3"><p className="text-sm font-black text-[var(--zs-theme-text)]">{item.zipCode}</p><p className="mt-1 text-sm font-bold text-[var(--zs-theme-primary-strong)]">{item.suppressed ? "Suppressed" : `${item.searchCount} searches`}</p></div>) : <p className="text-sm text-[var(--zs-theme-muted)]">No reportable ZIP demand cohorts yet.</p>}</div><p className="mt-5 text-xs leading-5 text-[var(--zs-theme-muted)]">{zipDemand?.methodology || "ZIP demand uses aggregate selections only."}</p></section></div>;
}

function CaseDetailModal({ caseRecord, canRecordOutcome, onChange, onOutcomeRecorded, onClose, onSave }: { caseRecord: CaseRecord; canRecordOutcome: boolean; onChange: (record: CaseRecord) => void; onOutcomeRecorded: (update: Partial<CaseRecord>) => void; onClose: () => void; onSave: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogA11y(dialogRef, true, onClose);
  const closing = caseRecord.status === "completed" || caseRecord.status === "closed";
  const titleId = `case-detail-${caseRecord.id}`;
  return <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-[var(--zs-color-overlay)] p-4 sm:items-center"><div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-[var(--zs-theme-surface)] p-6 shadow-2xl"><div className="flex items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-wide text-[var(--zs-theme-primary-strong)]">{caseRecord.caseNumber}</p><h2 id={titleId} className="mt-1 text-2xl font-black">{caseRecord.clientName}</h2><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">{caseRecord.serviceCategory} · created {formatDate(caseRecord.createdAt)}{isHousingStatus(caseRecord.housingStatus) ? ` · ${HOUSING_STATUS_LABELS[caseRecord.housingStatus].en}` : ""}{isAccessOutcome(caseRecord.accessOutcome) ? ` · ${ACCESS_OUTCOME_LABELS[caseRecord.accessOutcome]}` : ""}</p></div><button type="button" onClick={onClose} aria-label="Close case details" className="rounded-lg p-2 text-xl text-[var(--zs-theme-muted)] hover:bg-[var(--zs-theme-surface-muted)]"><span aria-hidden="true">×</span></button></div><div className="mt-6 grid gap-4 sm:grid-cols-2"><label className="text-sm font-bold text-[var(--zs-theme-text)]">Status<select value={caseRecord.status} onChange={(event) => onChange({ ...caseRecord, status: event.target.value as CaseRecord["status"] })} className="mt-1.5 w-full rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] px-3 py-2.5 outline-none focus:border-brand">{STATUS_OPTIONS.map((status) => <option key={status} value={status}>{status.replace("_", " ")}</option>)}</select></label><label className="text-sm font-bold text-[var(--zs-theme-text)]">Priority<select value={caseRecord.priority} onChange={(event) => onChange({ ...caseRecord, priority: event.target.value as CaseRecord["priority"] })} className="mt-1.5 w-full rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] px-3 py-2.5 outline-none focus:border-brand">{PRIORITY_OPTIONS.map((priority) => <option key={priority} value={priority}>{priority}</option>)}</select></label></div>{closing && !caseRecord.accessOutcome && <p role="status" className="mt-4 rounded-lg border border-[color-mix(in_srgb,var(--zs-color-warning-text)_35%,transparent)] bg-[var(--zs-color-warning-soft)] px-4 py-3 text-sm font-semibold text-[var(--zs-color-warning-text)]">Before closing, record below whether the person actually got the service. "Completed" alone does not tell us they were connected.</p>}<label className="mt-4 block text-sm font-bold text-[var(--zs-theme-text)]">Resolution notes<textarea value={caseRecord.resolutionNotes} onChange={(event) => onChange({ ...caseRecord, resolutionNotes: event.target.value })} className="mt-1.5 min-h-24 w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 outline-none focus:border-brand" placeholder="Record coordination steps, confirmation, or follow-up." /></label><AccessOutcomeRecorder caseRecord={caseRecord} canRecord={canRecordOutcome} onRecorded={(update) => onOutcomeRecorded(update as Partial<CaseRecord>)} /><div className="mt-6 flex justify-end gap-3"><button type="button" onClick={onClose} className="rounded-lg border border-[var(--zs-color-border)] px-4 py-2.5 text-sm font-bold text-[var(--zs-theme-muted)]">Cancel</button><button type="button" onClick={onSave} className="rounded-lg bg-brand px-4 py-2.5 text-sm font-bold text-white">Save case</button></div></div></div>;
}
