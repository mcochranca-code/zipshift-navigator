import React, { useEffect, useState } from "react";
import { Building2, MailPlus } from "lucide-react";
import { STAFF_ROLES, STAFF_ROLE_LABELS, STAFF_TEAMS, isClinicalTeam, type StaffRole } from "../../../shared/permissions";

type Agency = { id: string; name: string; agencyType: "program" | "partner"; county: string | null; dsaStatus: string; ackMode: string; isActive: boolean; memberCount?: number };
type Invite = { id: string; email: string; roleLabel: string; agencyName: string; status: "pending" | "accepted" | "expired" | "revoked"; expiresAt: number; createdAt: number };

const TEAM_LABELS: Record<string, string> = {
  intake_specialist: "Intake",
  care_coordinator: "Care coordination",
  peer_support_specialist: "Peer support",
  sud_specialist: "SUD",
  behavioral_health_specialist: "Behavioral health",
  medical_specialist: "Medical",
  residential_care_specialist: "Residential",
};
const TEAMED_ROLES: StaffRole[] = ["navigator", "outreach", "clinical", "supervisor"];

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "include", ...init });
  const text = await response.text();
  let parsed: any = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { throw new Error("The server returned an unexpected response."); }
  if (!response.ok) throw new Error(parsed?.error || "Request failed.");
  return parsed as T;
}

/** Invite-only staff accounts (role and agency preset, single use, 72 h) and agency management. */
export default function StaffInvitesPanel() {
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [form, setForm] = useState({ email: "", displayName: "", role: "navigator" as StaffRole, agencyId: "", team: "care_coordinator" });
  const [agencyForm, setAgencyForm] = useState({ name: "", agencyType: "partner", county: "Stanislaus" });
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = async () => {
    try {
      const [agencyData, inviteData] = await Promise.all([
        requestJson<{ agencies: Agency[] }>("/api/admin/agencies"),
        requestJson<{ invites: Invite[] }>("/api/admin/invites"),
      ]);
      setAgencies(agencyData.agencies);
      setInvites(inviteData.invites);
      setForm((current) => current.agencyId ? current : { ...current, agencyId: agencyData.agencies.find((agency) => agency.isActive)?.id || "" });
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to load agencies and invites."); }
  };
  useEffect(() => { void load(); }, []);

  const teamChoices = form.role === "clinical" ? STAFF_TEAMS.filter((team) => isClinicalTeam(team)) : form.role === "supervisor" ? STAFF_TEAMS : STAFF_TEAMS.filter((team) => !isClinicalTeam(team) && team !== "peer_support_specialist");
  const partnerAgencies = agencies.filter((agency) => agency.isActive && agency.agencyType === "partner");
  const agencyChoices = form.role === "partner_intake" ? partnerAgencies : agencies.filter((agency) => agency.isActive);

  const setRole = (role: StaffRole) => {
    const team = role === "clinical" ? "sud_specialist" : TEAMED_ROLES.includes(role) ? "care_coordinator" : "";
    const agencyId = role === "partner_intake" ? partnerAgencies[0]?.id || "" : form.agencyId;
    setForm({ ...form, role, team, agencyId });
  };

  const sendInvite = async (event: React.FormEvent) => {
    event.preventDefault();
    setMessage(null); setInviteLink(null);
    try {
      const result = await requestJson<{ inviteUrl: string; expiresAt: number }>("/api/admin/invites", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: form.email, displayName: form.displayName || undefined, role: form.role, agencyId: form.agencyId, team: TEAMED_ROLES.includes(form.role) ? form.team : undefined }) });
      setInviteLink(result.inviteUrl);
      setMessage(`Invite ready. It works once and expires ${new Date(result.expiresAt).toLocaleString()}.`);
      setForm({ ...form, email: "", displayName: "" });
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to create the invite."); }
  };

  const revoke = async (invite: Invite) => {
    try { await requestJson(`/api/admin/invites/${invite.id}/revoke`, { method: "POST" }); setMessage(`Invite for ${invite.email} revoked.`); await load(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Unable to revoke the invite."); }
  };

  const addAgency = async (event: React.FormEvent) => {
    event.preventDefault();
    try { await requestJson("/api/admin/agencies", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(agencyForm) }); setMessage(`${agencyForm.name} added.`); setAgencyForm({ ...agencyForm, name: "" }); await load(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Unable to add the agency."); }
  };

  const field = "mt-1 block w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 text-sm";
  return <section className="grid gap-6 xl:grid-cols-[1.1fr_.9fr]">
    <form onSubmit={sendInvite} className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6">
      <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-[.16em] text-[var(--zs-theme-primary-strong)]">Invite-only accounts</p><h2 className="mt-1 text-xl font-black">Invite a staff member</h2><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">The person sets their own password and must set up two-step sign-in. Admins never type passwords.</p></div><MailPlus className="text-brand" aria-hidden="true" /></div>
      {message && <div role="status" className="mt-4 rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-primary-soft)] px-4 py-3 text-sm font-semibold text-[var(--zs-theme-text)]">{message}</div>}
      {inviteLink && <label className="mt-3 block text-xs font-bold text-[var(--zs-theme-muted)]">Send this link to the person directly (shown once)<input readOnly value={inviteLink} onFocus={(event) => event.currentTarget.select()} className={`${field} font-mono text-xs`} /></label>}
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-semibold text-[var(--zs-theme-text)]">Email<input required type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} className={field} /></label>
        <label className="text-sm font-semibold text-[var(--zs-theme-text)]">Name (optional)<input value={form.displayName} onChange={(event) => setForm({ ...form, displayName: event.target.value })} className={field} /></label>
        <label className="text-sm font-semibold text-[var(--zs-theme-text)]">Role<select value={form.role} onChange={(event) => setRole(event.target.value as StaffRole)} className={field}>{STAFF_ROLES.map((role) => <option key={role} value={role}>{STAFF_ROLE_LABELS[role]}</option>)}</select></label>
        <label className="text-sm font-semibold text-[var(--zs-theme-text)]">Agency<select required value={form.agencyId} onChange={(event) => setForm({ ...form, agencyId: event.target.value })} className={field}><option value="">Choose an agency</option>{agencyChoices.map((agency) => <option key={agency.id} value={agency.id}>{agency.name}{agency.agencyType === "partner" ? " (partner)" : ""}</option>)}</select></label>
        {TEAMED_ROLES.includes(form.role) && <label className="text-sm font-semibold text-[var(--zs-theme-text)]">Team<select value={form.team} onChange={(event) => setForm({ ...form, team: event.target.value })} className={field}>{teamChoices.map((team) => <option key={team} value={team}>{TEAM_LABELS[team]}</option>)}</select></label>}
      </div>
      {form.role === "partner_intake" && !partnerAgencies.length && <p className="mt-3 text-sm text-[var(--zs-color-warning-text)]">Add a partner agency first; partner intake users belong to one.</p>}
      <button className="mt-5 rounded-lg bg-brand px-4 py-2.5 text-sm font-bold text-white">Create invite</button>
      <h3 className="mt-6 text-sm font-black">Recent invites</h3>
      <ul className="mt-2 space-y-2">{invites.slice(0, 10).map((invite) => <li key={invite.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--zs-color-border)] px-3 py-2 text-sm"><span><strong>{invite.email}</strong> · {invite.roleLabel} · {invite.agencyName}</span><span className="flex items-center gap-2"><span className="rounded-full bg-[var(--zs-theme-surface-muted)] px-2 py-0.5 text-xs font-bold text-[var(--zs-theme-text)]">{invite.status}</span>{invite.status === "pending" && <button type="button" onClick={() => void revoke(invite)} className="rounded border border-[var(--zs-color-border)] px-2 py-1 text-xs font-bold">Revoke</button>}</span></li>)}{!invites.length && <li className="text-sm text-[var(--zs-theme-muted)]">No invites yet.</li>}</ul>
    </form>
    <form onSubmit={addAgency} className="rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-6">
      <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-black uppercase tracking-[.16em] text-[var(--zs-theme-primary-strong)]">Agencies</p><h2 className="mt-1 text-xl font-black">Agencies and partners</h2><p className="mt-1 text-sm text-[var(--zs-theme-muted)]">Each case belongs to an agency. Partner agencies receive handoffs and see only their own.</p></div><Building2 className="text-brand" aria-hidden="true" /></div>
      <ul className="mt-4 space-y-2">{agencies.map((agency) => <li key={agency.id} className="rounded-lg border border-[var(--zs-color-border)] px-3 py-2 text-sm"><strong>{agency.name}</strong> · {agency.agencyType === "partner" ? "Partner" : "Program"}{agency.county ? ` · ${agency.county}` : ""} · data-sharing: {agency.dsaStatus} · {agency.memberCount ?? 0} staff{agency.isActive ? "" : " · inactive"}</li>)}</ul>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-semibold text-[var(--zs-theme-text)]">Agency name<input required minLength={2} value={agencyForm.name} onChange={(event) => setAgencyForm({ ...agencyForm, name: event.target.value })} className={field} /></label>
        <label className="text-sm font-semibold text-[var(--zs-theme-text)]">Type<select value={agencyForm.agencyType} onChange={(event) => setAgencyForm({ ...agencyForm, agencyType: event.target.value })} className={field}><option value="partner">Partner agency</option><option value="program">Program agency</option></select></label>
        <label className="text-sm font-semibold text-[var(--zs-theme-text)]">County<input value={agencyForm.county} onChange={(event) => setAgencyForm({ ...agencyForm, county: event.target.value })} className={field} /></label>
      </div>
      <button className="mt-5 rounded-lg border border-brand bg-[var(--zs-theme-surface)] px-4 py-2.5 text-sm font-bold text-[var(--zs-theme-primary-strong)]">Add agency</button>
    </form>
  </section>;
}
