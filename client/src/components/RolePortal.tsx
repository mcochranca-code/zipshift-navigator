import React from "react";
import { Bell, BriefcaseBusiness, ChevronRight, ClipboardList, Compass, FileBarChart2, HeartHandshake, LayoutDashboard, ShieldCheck, UsersRound } from "lucide-react";
import { useState } from "react";
import { isResearchOnly } from "../../../shared/accessPolicy";
import { Badge, Button, Card } from "./kit/Kit";

type PortalDestination = "home" | "admin-dashboard" | "researcher-analytics" | "staff-intake" | "referrals-dispatch" | "care-coordination" | "specialist-dashboard" | "notifications";
type PortalUser = { displayName: string; email: string; role: "client" | "admin" | "researcher"; specialistRole?: string | null } | null;

type RolePortalProps = {
  onNavigate: (destination: PortalDestination) => void;
  user?: PortalUser;
};

const roles = [
  { key: "client" as const, label: "Client", description: "Access essential resources, track requested services, and review community assistance centers.", features: ["Direct Help", "Route Finder", "Verified Directory"], icon: Compass, action: "home" as PortalDestination, accent: "var(--zs-theme-primary-strong)" },
  { key: "researcher" as const, label: "Researcher", description: "Analyze geographic service distribution, export intake data, and generate outcome reports.", features: ["Data Exporter", "Coverage Heatmaps", "Policy Metrics"], icon: FileBarChart2, action: "researcher-analytics" as PortalDestination, accent: "var(--zs-theme-primary)" },
  { key: "admin" as const, label: "Admin Partner", description: "Manage verified provider listings, approve referrals, and configure automated navigation pipelines.", features: ["Listing Approvals", "Access Control", "System Logs"], icon: ShieldCheck, action: "admin-dashboard" as PortalDestination, accent: "var(--zs-color-warning-text)" },
  { key: "care-team" as const, label: "Care Coordination", description: "View specialist caseloads first, then complete intake, Medi-Cal, peer-support, SUD, behavioral-health, and residential-care forms.", features: ["Caseload Dashboard", "Consent Forms", "Warm Handoffs"], icon: HeartHandshake, action: "specialist-dashboard" as PortalDestination, accent: "var(--zs-color-info-text)" },
];

export default function RolePortal({ onNavigate, user = null }: RolePortalProps) {
  const [mode, setMode] = useState<"workspace" | "website">("workspace");
  // Research-only accounts cannot open identified care workspaces, so those
  // shortcuts and cards are not offered to them.
  const researchOnly = isResearchOnly(user);
  const visibleRoles = researchOnly ? roles.filter((item) => item.key === "client" || item.key === "researcher") : roles;
  return (
    <main className="zs-scope-blue zs-staff-shell zs-portal" aria-labelledby="portal-title">
      <div className="zs-staff-main zs-stack" style={{ maxWidth: 1180, margin: "0 auto", width: "100%" }}>
        <header className="zs-staff-header">
          <div>
            <p className="zs-eyebrow">Choose a workspace</p>
            <h1 id="portal-title" tabIndex={-1}>ZipShift Navigator</h1>
            <p>Open the public site or the workspace for your role. You stay signed in as you move between them.</p>
          </div>
          {user ? <Card tone="flat"><strong>Signed in as {user.displayName}</strong><p className="zs-card__sub" style={{ textTransform: "capitalize" }}>{user.role} access · {user.email}</p></Card> : null}
        </header>
        <div className="zs-segmented" role="tablist" aria-label="View or website mode">
          <button type="button" role="tab" aria-selected={mode === "workspace"} onClick={() => setMode("workspace")}>Workspace mode</button>
          <button type="button" role="tab" aria-selected={mode === "website"} onClick={() => setMode("website")}>Website view</button>
        </div>
        {mode === "website" ? <Card tone="accent"><p className="zs-eyebrow">Public navigator</p><h2 className="zs-card__title">Find verified help near you</h2><p className="zs-card__sub">Browse the public directory, plan a route, and start a client profile when you are ready.</p><div className="zs-btn-row" style={{ marginTop: 10 }}><Button onClick={() => onNavigate("home")}>Open website <ChevronRight size={16} aria-hidden="true" /></Button></div></Card> : null}
        <nav aria-label="Portal workflow shortcuts" className="zs-btn-row">
          <Button tone="secondary" size="sm" onClick={() => onNavigate("home")}><Compass size={16} aria-hidden="true" /> Client</Button>
          {!researchOnly && <>
            <Button tone="secondary" size="sm" onClick={() => onNavigate("staff-intake")}><ClipboardList size={16} aria-hidden="true" /> Staff intake</Button>
            <Button tone="secondary" size="sm" onClick={() => onNavigate("referrals-dispatch")}><BriefcaseBusiness size={16} aria-hidden="true" /> Referrals</Button>
            <Button tone="secondary" size="sm" onClick={() => onNavigate("care-coordination")}><HeartHandshake size={16} aria-hidden="true" /> Care team</Button>
            <Button tone="secondary" size="sm" onClick={() => onNavigate("specialist-dashboard")}><LayoutDashboard size={16} aria-hidden="true" /> Specialist dashboard</Button>
          </>}
          <Button tone="secondary" size="sm" onClick={() => onNavigate("notifications")}><Bell size={16} aria-hidden="true" /> Notifications</Button>
        </nav>
        <section className="zs-grid-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }} aria-label="Available ZipShift workspaces">
          {visibleRoles.map(({ key, label, description, features, icon: Icon, action }) => (
            <Card key={key} className="zs-stage-card" aria-labelledby={`portal-${key}`}>
              <span className="zs-list-row__icon" aria-hidden="true"><Icon size={21} /></span>
              <h2 id={`portal-${key}`} className="zs-card__title">{label}</h2>
              <p className="zs-card__sub">{description}</p>
              <div className="zs-btn-row" style={{ gap: 6 }}>{features.map((feature) => <Badge key={feature} tone="neutral">{feature}</Badge>)}</div>
              <Button block onClick={() => onNavigate(action)}>Access workspace <ChevronRight size={16} aria-hidden="true" /></Button>
            </Card>
          ))}
        </section>
        <p className="zs-field__hint"><UsersRound size={14} aria-hidden="true" /> Every workspace checks your role on the server. Staff accounts use two-step sign-in.</p>
      </div>
    </main>
  );
}
