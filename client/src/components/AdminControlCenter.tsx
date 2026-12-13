import React, { useEffect, useState } from "react";
import { AGENCY_DEFAULT_ACCENT, AGENCY_DEFAULT_SURFACE } from "../lib/agencyDefaults";
import { FilePenLine, KeyRound, ShieldCheck, UserCog, UserRoundCheck, UserRoundX } from "lucide-react";
import StudyConsentManager from "./StudyConsentManager";
import DatabaseParityDashboard from "./DatabaseParityDashboard";
import { SkeletonList } from "./motion/Loaders";
import { DEFAULT_BRAND_COLOR, MIN_TEXT_CONTRAST, contrastRatio, formatRatio } from "../../../shared/contrast";
import { STAFF_ROLES, STAFF_ROLE_LABELS, type StaffRole } from "../../../shared/permissions";

type AdminUser = { id: string; email: string; displayName: string; role: "client" | "admin" | "researcher"; specialistRole?: string | null; isActive: boolean; createdAt: number; staffRole?: StaffRole | null; staffRoleLabel?: string | null; membershipId?: string | null; team?: string | null; agencyName?: string | null; mfaEnabled?: boolean };
type AdminPage = { id: string; slug: string; title: string; content: Record<string, unknown>; isPublished: boolean; updatedAt: number };
type AuditEntry = { id: string; action: string; targetType: string; targetId: string | null; actorName: string; createdAt: number };
type GlobalEditorSettings = { brandColor: string; accentColor: string; surfaceColor: string; textScale: number; radiusScale: number; sidebarDefaultCollapsed: boolean };
type GlobalRevision = { id: string; settingKey: keyof GlobalEditorSettings; previousValue: unknown; nextValue: unknown; changedBy: string; createdAt: number };

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "include", ...init });
  const body = await response.text();
  const parsed = body ? JSON.parse(body) : null;
  if (!response.ok) throw new Error(parsed?.error || "Request failed.");
  return parsed as T;
}

export default function AdminControlCenter() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [pages, setPages] = useState<AdminPage[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [selectedPage, setSelectedPage] = useState<AdminPage | null>(null);
  const [pageForm, setPageForm] = useState({ slug: "", title: "", content: '{\n  "headline": "",\n  "body": ""\n}', isPublished: true });
  const [resetLink, setResetLink] = useState<{ email: string; url: string } | null>(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [globalSettings, setGlobalSettings] = useState<GlobalEditorSettings>({ brandColor: DEFAULT_BRAND_COLOR, accentColor: AGENCY_DEFAULT_ACCENT, surfaceColor: AGENCY_DEFAULT_SURFACE, textScale: 1, radiusScale: 1, sidebarDefaultCollapsed: false });
  const [appliedGlobalSettings, setAppliedGlobalSettings] = useState<GlobalEditorSettings>({ brandColor: DEFAULT_BRAND_COLOR, accentColor: AGENCY_DEFAULT_ACCENT, surfaceColor: AGENCY_DEFAULT_SURFACE, textScale: 1, radiusScale: 1, sidebarDefaultCollapsed: false });
  const [globalRevisions, setGlobalRevisions] = useState<GlobalRevision[]>([]);
  const [globalSaving, setGlobalSaving] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [userData, pageData, auditData, globalData] = await Promise.all([
        requestJson<{ users: AdminUser[] }>("/api/admin/users"),
        requestJson<{ pages: AdminPage[] }>("/api/admin/pages"),
        requestJson<{ entries: AuditEntry[] }>("/api/admin/audit"),
        requestJson<{ settings: GlobalEditorSettings; revisions: GlobalRevision[] }>("/api/admin/global-settings"),
      ]);
      setUsers(userData.users); setPages(pageData.pages); setAudit(auditData.entries);
      setGlobalSettings(globalData.settings); setAppliedGlobalSettings(globalData.settings); setGlobalRevisions(globalData.revisions);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to load administrator controls."); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);

  const updateUser = async (user: AdminUser, patch: Partial<AdminUser>) => {
    try { await requestJson(`/api/admin/users/${user.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) }); setMessage(`${user.email} updated.`); await load(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Unable to update account."); }
  };
  // Admins never type a password: they issue a single-use reset link the person opens themselves.
  const issueResetLink = async (user: AdminUser) => {
    try { const result = await requestJson<{ resetUrl: string }>(`/api/admin/users/${user.id}/reset-link`, { method: "POST" }); setResetLink({ email: user.email, url: result.resetUrl }); setMessage(`Reset link ready for ${user.email}. Their sessions were signed out.`); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Unable to create a reset link."); }
  };
  const resetMfa = async (user: AdminUser) => {
    try { await requestJson(`/api/admin/users/${user.id}/mfa-reset`, { method: "POST" }); setMessage(`${user.email} will set up two-step sign-in again at next sign-in.`); await load(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Unable to reset two-step sign-in."); }
  };
  const changeRole = async (user: AdminUser, role: StaffRole) => {
    if (!user.membershipId) { setMessage("This account has no agency membership yet. Invite them or add a membership first."); return; }
    try { await requestJson(`/api/admin/memberships/${user.membershipId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role, team: role === "clinical" ? "sud_specialist" : null }) }); setMessage(`${user.email} is now ${STAFF_ROLE_LABELS[role]}. They will sign in again.`); await load(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Unable to change the role."); }
  };
  const savePage = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const content = JSON.parse(pageForm.content) as Record<string, unknown>;
      if (selectedPage) await requestJson(`/api/admin/pages/${selectedPage.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: pageForm.title, content, isPublished: pageForm.isPublished }) });
      else await requestJson("/api/admin/pages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug: pageForm.slug, title: pageForm.title, content, isPublished: pageForm.isPublished }) });
      setMessage("Website page saved."); setSelectedPage(null); setPageForm({ slug: "", title: "", content: '{\n  "headline": "",\n  "body": ""\n}', isPublished: true }); await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Page content must be valid JSON."); }
  };
  const selectPage = (page: AdminPage) => { setSelectedPage(page); setPageForm({ slug: page.slug, title: page.title, content: JSON.stringify(page.content, null, 2), isPublished: page.isPublished }); };
  const refreshGlobalRevisions = async () => {
    const data = await requestJson<{ revisions: GlobalRevision[] }>("/api/admin/global-settings");
    setGlobalRevisions(data.revisions);
  };
  const brandRatio = contrastRatio(globalSettings.brandColor) ?? 0;
  const brandPasses = brandRatio >= MIN_TEXT_CONTRAST;
  const saveGlobalSettings = async () => {
    if (!brandPasses) { setMessage(`Brand color needs at least ${MIN_TEXT_CONTRAST}:1 contrast with white; ${globalSettings.brandColor} is ${formatRatio(brandRatio)}.`); return; }
    setGlobalSaving(true);
    try {
      const result = await requestJson<{ settings: GlobalEditorSettings }>("/api/admin/global-settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ settings: globalSettings }) });
      setGlobalSettings(result.settings);
      setAppliedGlobalSettings(result.settings);
      setPreviewMode(false);
      setMessage("Global appearance saved. The active Navigator updated immediately.");
      window.dispatchEvent(new CustomEvent("zipshift-global-settings-updated", { detail: result.settings }));
      await refreshGlobalRevisions();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to save global appearance."); }
    finally { setGlobalSaving(false); }
  };
  const undoGlobalSetting = async (settingKey: keyof GlobalEditorSettings) => {
    setGlobalSaving(true);
    try {
      const result = await requestJson<{ settings: GlobalEditorSettings }>("/api/admin/global-settings/undo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ settingKey }) });
      setGlobalSettings(result.settings);
      setAppliedGlobalSettings(result.settings);
      setMessage(`${settingKey} reverted to the previous saved value.`);
      window.dispatchEvent(new CustomEvent("zipshift-global-settings-updated", { detail: result.settings }));
      await refreshGlobalRevisions();
    } catch (error) { setMessage(error instanceof Error ? error.message : "There is no saved revision to undo."); }
    finally { setGlobalSaving(false); }
  };
  const previewGlobalSettings = () => {
    setPreviewMode(true);
    window.dispatchEvent(new CustomEvent("zipshift-global-settings-updated", { detail: globalSettings }));
    setMessage("Draft preview is active for this session. Save global changes to publish it.");
  };
  const exitPreview = () => {
    setPreviewMode(false);
    setGlobalSettings(appliedGlobalSettings);
    window.dispatchEvent(new CustomEvent("zipshift-global-settings-updated", { detail: appliedGlobalSettings }));
    setMessage("Draft preview closed; the last applied settings are restored.");
  };

  if (loading) return <div className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6"><SkeletonList rows={4} avatar={false} label="Loading secure administration controls…" /></div>;
  return <div className="space-y-6">
    {message && <div className="rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-primary-soft)] px-4 py-3 text-sm font-semibold text-[var(--zs-theme-primary-strong)]" role="status">{message}</div>}
    <StudyConsentManager />
    <DatabaseParityDashboard />
    <section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-[.16em] text-[var(--zs-theme-primary-strong)]">Identity & security</p><h2 className="mt-1 text-xl font-black">Account access control</h2><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">Change agency roles, suspend accounts, issue reset links, and reset two-step sign-in. Passwords are never typed or shown here.</p></div><ShieldCheck className="text-brand" /></div><div className="mt-5 overflow-x-auto"><table className="w-full min-w-[960px] text-left text-sm"><thead className="border-b border-[var(--zs-color-border)] text-xs uppercase tracking-wide text-[var(--zs-theme-muted)]"><tr><th className="px-3 py-3">Account</th><th className="px-3 py-3">Staff role</th><th className="px-3 py-3">Agency · team</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Tools</th></tr></thead><tbody>{users.map((user) => <tr key={user.id} className="border-b border-[var(--zs-color-border)]"><td className="px-3 py-3"><div className="font-bold">{user.displayName}</div><div className="text-xs text-[var(--zs-theme-muted)]">{user.email}</div></td><td className="px-3 py-3">{user.role === "client" ? <span className="text-[var(--zs-theme-muted)]">Client</span> : <select aria-label={`Staff role for ${user.email}`} value={user.staffRole || ""} onChange={(event) => void changeRole(user, event.target.value as StaffRole)} className="rounded border border-[var(--zs-color-border)] px-2 py-1.5">{STAFF_ROLES.map((role) => <option key={role} value={role}>{STAFF_ROLE_LABELS[role]}</option>)}</select>}</td><td className="px-3 py-3 text-xs text-[var(--zs-theme-muted)]">{user.role === "client" ? "—" : `${user.agencyName || "Default agency"}${user.team ? ` · ${user.team.replace(/_/g, " ")}` : ""}`}{user.role !== "client" && <div className={user.mfaEnabled ? "text-[var(--zs-color-success-text)]" : "text-[var(--zs-color-warning-text)]"}>{user.mfaEnabled ? "Two-step on" : "Two-step not set up"}</div>}</td><td className="px-3 py-3"><span className={`rounded-full px-2 py-1 text-xs font-bold ${user.isActive ? "bg-[var(--zs-color-success-soft)] text-[var(--zs-color-success-text)]" : "bg-[var(--zs-color-danger-soft)] text-[var(--zs-color-danger-text)]"}`}>{user.isActive ? "Active" : "Suspended"}</span></td><td className="px-3 py-3"><div className="flex flex-wrap gap-2"><button type="button" onClick={() => void updateUser(user, { isActive: !user.isActive })} className="inline-flex items-center gap-1 rounded border border-[var(--zs-color-border)] px-2 py-1.5 text-xs font-bold hover:bg-[var(--zs-theme-surface-muted)]">{user.isActive ? <UserRoundX size={13} /> : <UserRoundCheck size={13} />}{user.isActive ? "Suspend" : "Activate"}</button><button type="button" onClick={() => void issueResetLink(user)} className="inline-flex items-center gap-1 rounded border border-[var(--zs-color-border)] px-2 py-1.5 text-xs font-bold hover:bg-[var(--zs-theme-surface-muted)]"><KeyRound size={13} />Reset link</button>{user.role !== "client" && user.mfaEnabled && <button type="button" onClick={() => void resetMfa(user)} className="inline-flex items-center gap-1 rounded border border-[var(--zs-color-border)] px-2 py-1.5 text-xs font-bold hover:bg-[var(--zs-theme-surface-muted)]"><ShieldCheck size={13} />Reset two-step</button>}</div></td></tr>)}</tbody></table></div>{resetLink && <label className="mt-5 block rounded-lg bg-[var(--zs-theme-surface-muted)] p-4 text-xs font-bold text-[var(--zs-theme-muted)]">Reset link for {resetLink.email} (works once, 30 minutes; send it directly)<input readOnly value={resetLink.url} onFocus={(event) => event.currentTarget.select()} className="mt-1 block w-full rounded border border-[var(--zs-color-border)] px-3 py-2 font-mono text-xs" /></label>}</section>
    <section className="grid gap-6 xl:grid-cols-[1.1fr_.9fr]"><form onSubmit={savePage} className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-[.16em] text-[var(--zs-theme-primary-strong)]">Website editor</p><h2 className="mt-1 text-xl font-black">Edit webpages</h2><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">Manage lightweight page content as structured JSON, with publish control and audit history.</p></div><FilePenLine className="text-brand" /></div><div className="mt-5 grid gap-3"><input required disabled={Boolean(selectedPage)} value={pageForm.slug} onChange={(event) => setPageForm({ ...pageForm, slug: event.target.value })} placeholder="page-slug" className="rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 text-sm" /><input required value={pageForm.title} onChange={(event) => setPageForm({ ...pageForm, title: event.target.value })} placeholder="Page title" className="rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 text-sm" /><textarea required rows={9} aria-label="Page content" value={pageForm.content} onChange={(event) => setPageForm({ ...pageForm, content: event.target.value })} className="rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 font-mono text-xs" /><label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={pageForm.isPublished} onChange={(event) => setPageForm({ ...pageForm, isPublished: event.target.checked })} /> Published on public page endpoint</label><div className="flex gap-2"><button className="rounded-lg bg-brand px-4 py-2.5 text-sm font-bold text-white">{selectedPage ? "Save page" : "Create page"}</button>{selectedPage && <button type="button" onClick={() => { setSelectedPage(null); setPageForm({ slug: "", title: "", content: '{\n  "headline": "",\n  "body": ""\n}', isPublished: true }); }} className="rounded-lg border border-[var(--zs-color-border)] px-4 py-2.5 text-sm font-bold">New page</button>}</div></div></form><div className="space-y-6"><section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6"><h2 className="text-lg font-black">Managed pages</h2><div className="mt-4 space-y-2">{pages.length ? pages.map((page) => <button key={page.id} type="button" onClick={() => selectPage(page)} className="flex w-full items-center justify-between rounded-lg border border-[var(--zs-color-border)] p-3 text-left hover:bg-[var(--zs-theme-surface-muted)]"><span><span className="block text-sm font-bold">{page.title}</span><span className="text-xs text-[var(--zs-theme-muted)]">/{page.slug} · {page.isPublished ? "Published" : "Draft"}</span></span><UserCog size={15} className="text-[var(--zs-theme-muted)]" /></button>) : <p className="text-sm text-[var(--zs-theme-muted)]">No managed pages yet.</p>}</div></section><section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6"><h2 className="text-lg font-black">Security audit</h2><div className="mt-4 space-y-3">{audit.slice(0, 6).map((entry) => <div key={entry.id} className="flex items-start gap-3 text-xs"><KeyRound size={14} className="mt-0.5 text-brand" /><div><strong>{entry.action.replace(/_/g, " ")}</strong><div className="text-[var(--zs-theme-muted)]">{entry.actorName} · {new Date(entry.createdAt).toLocaleString()}</div></div></div>)}{!audit.length && <p className="text-sm text-[var(--zs-theme-muted)]">Admin actions will appear here.</p>}</div></section></div></section>
    <section className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-[.16em] text-[var(--zs-theme-primary-strong)]">Editors suite</p><h2 className="mt-1 text-xl font-black">Global appearance controls</h2><p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--zs-theme-muted)]">Apply carefully bounded, site-wide visual changes. Every saved field creates a revision that can be undone independently.</p></div><FilePenLine className="text-brand" /></div>
      <div className="mt-5 grid gap-4 md:grid-cols-3">
        <label className="text-sm font-bold text-[var(--zs-theme-text)]">Brand color<input type="color" value={globalSettings.brandColor} onChange={(event) => setGlobalSettings({ ...globalSettings, brandColor: event.target.value })} className="mt-2 h-11 w-full cursor-pointer rounded border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-1" /><span className="mt-1 block font-mono text-xs font-normal text-[var(--zs-theme-muted)]">{globalSettings.brandColor}</span><span role="status" className={`mt-1 block text-xs font-bold ${brandPasses ? "text-[var(--zs-color-success-text)]" : "text-[var(--zs-color-danger-text)]"}`}>Contrast with white: {formatRatio(brandRatio)} {brandPasses ? "— passes 4.5:1" : "— needs at least 4.5:1"}</span></label>
        <label className="text-sm font-bold text-[var(--zs-theme-text)]">Accent color<input type="color" value={globalSettings.accentColor} onChange={(event) => setGlobalSettings({ ...globalSettings, accentColor: event.target.value })} className="mt-2 h-11 w-full cursor-pointer rounded border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-1" /><span className="mt-1 block font-mono text-xs font-normal text-[var(--zs-theme-muted)]">{globalSettings.accentColor}</span></label>
        <label className="text-sm font-bold text-[var(--zs-theme-text)]">Workspace surface<input type="color" value={globalSettings.surfaceColor} onChange={(event) => setGlobalSettings({ ...globalSettings, surfaceColor: event.target.value })} className="mt-2 h-11 w-full cursor-pointer rounded border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-1" /><span className="mt-1 block font-mono text-xs font-normal text-[var(--zs-theme-muted)]">{globalSettings.surfaceColor}</span></label>
        <label className="text-sm font-bold text-[var(--zs-theme-text)]">Text scale <span className="font-normal text-[var(--zs-theme-muted)]">{Math.round(globalSettings.textScale * 100)}%</span><input type="range" min="0.9" max="1.2" step="0.05" value={globalSettings.textScale} onChange={(event) => setGlobalSettings({ ...globalSettings, textScale: Number(event.target.value) })} className="mt-3 w-full accent-brand" /></label>
        <label className="text-sm font-bold text-[var(--zs-theme-text)]">Corner scale <span className="font-normal text-[var(--zs-theme-muted)]">{Math.round(globalSettings.radiusScale * 100)}%</span><input type="range" min="0.75" max="1.25" step="0.05" value={globalSettings.radiusScale} onChange={(event) => setGlobalSettings({ ...globalSettings, radiusScale: Number(event.target.value) })} className="mt-3 w-full accent-brand" /></label>
        <label className="flex items-center gap-2 self-end pb-1 text-sm font-bold text-[var(--zs-theme-text)]"><input type="checkbox" checked={globalSettings.sidebarDefaultCollapsed} onChange={(event) => setGlobalSettings({ ...globalSettings, sidebarDefaultCollapsed: event.target.checked })} className="h-4 w-4 accent-brand" /> Default sidebar collapsed</label>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-3"><button type="button" disabled={globalSaving} onClick={previewGlobalSettings} className="rounded-lg border border-brand bg-[var(--zs-theme-surface)] px-4 py-2.5 text-sm font-bold text-[var(--zs-theme-primary-strong)]">{previewMode ? "Preview active" : "Preview draft"}</button>{previewMode && <button type="button" disabled={globalSaving} onClick={exitPreview} className="rounded-lg border border-[var(--zs-color-border)] px-4 py-2.5 text-sm font-bold">Exit preview</button>}<button type="button" disabled={globalSaving} onClick={() => void saveGlobalSettings()} aria-disabled={!brandPasses} className="rounded-lg bg-brand px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60">{globalSaving ? "Saving…" : "Save global changes"}</button><span className="text-xs text-[var(--zs-theme-muted)]">{previewMode ? "Draft styles are visible across this session; they are not saved yet." : "Edit, preview, then save when ready."}</span></div>
      <div className="mt-6 border-t border-[var(--zs-color-border)] pt-5"><h3 className="text-sm font-black">Undo history</h3><div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{(Object.keys(globalSettings) as Array<keyof GlobalEditorSettings>).map((key) => { const revision = globalRevisions.find((item) => item.settingKey === key); return <div key={key} className="flex items-center justify-between gap-2 rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface-muted)] px-3 py-2"><div><div className="text-xs font-bold text-[var(--zs-theme-text)]">{key.replace(/([A-Z])/g, " $1")}</div><div className="text-[11px] text-[var(--zs-theme-muted)]">{revision ? `Changed ${new Date(revision.createdAt).toLocaleString()}` : "No saved revision"}</div></div><button type="button" disabled={!revision || globalSaving} onClick={() => void undoGlobalSetting(key)} className="rounded border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] px-2 py-1 text-xs font-bold text-[var(--zs-theme-primary-strong)] disabled:cursor-not-allowed disabled:opacity-40">Undo</button></div>; })}</div><h3 className="mt-6 text-sm font-black">Detailed settings history</h3><div className="mt-3 max-h-72 space-y-2 overflow-y-auto">{globalRevisions.length ? globalRevisions.slice(0, 12).map((revision) => <div key={revision.id} className="rounded-lg border border-[var(--zs-color-border)] p-3 text-xs"><div className="flex flex-wrap justify-between gap-2"><strong>{revision.settingKey.replace(/([A-Z])/g, " $1")}</strong><span className="text-[var(--zs-theme-muted)]">{new Date(revision.createdAt).toLocaleString()} · {revision.changedBy}</span></div><div className="mt-2 grid gap-2 sm:grid-cols-2"><div><span className="font-semibold text-[var(--zs-theme-muted)]">Before</span><pre className="mt-1 overflow-x-auto rounded bg-[var(--zs-theme-surface-muted)] p-2 text-[10px]">{JSON.stringify(revision.previousValue, null, 2)}</pre></div><div><span className="font-semibold text-[var(--zs-theme-muted)]">After</span><pre className="mt-1 overflow-x-auto rounded bg-[var(--zs-theme-primary-soft)] p-2 text-[10px]">{JSON.stringify(revision.nextValue, null, 2)}</pre></div></div></div>) : <p className="text-sm text-[var(--zs-theme-muted)]">Saved appearance revisions will appear here with before-and-after values.</p>}</div></div>
    </section>
  </div>;
}
