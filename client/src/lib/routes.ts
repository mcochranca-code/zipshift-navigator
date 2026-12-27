/**
 * One place for every screen ZipShift can open, the deep links into them,
 * the menu (grouped, filtered by role), and where each notification leads.
 *
 * The sidebar, the hamburger drawer and the notification cards all use the
 * same `AppRoute` objects, so a tap on "Unsigned care document" and a tap on
 * "Care coordination" in the menu land on the same screen with the same
 * shared header and components.
 *
 * Roles: what a staff member sees comes from shared/permissions.ts (`can`).
 * The server still enforces every route; hiding an entry is only a courtesy.
 */
import type { NotificationLink } from "../../../shared/notificationLinks";
import { can, capabilityScope, legacyStaffRole, type Capability, type StaffRole } from "../../../shared/permissions";

export const APP_SCREENS = [
  "splash", "home", "map", "favorites", "gethelp", "more",
  "search-results", "resource-detail", "before-you-go", "directions",
  "about", "privacy", "terms", "feedback", "settings", "referral-status",
  "intake-form", "admin-dashboard", "researcher-analytics", "referral-history", "client-profile", "client-directory", "county-directory", "emergency-directory", "notifications", "referral-destination", "role-portal", "staff-intake", "referrals-dispatch", "care-coordination", "specialist-dashboard", "guided-entry", "staff-home", "coverage-updates",
] as const;
export type AppScreen = (typeof APP_SCREENS)[number];

/** Staff workspace sections (StaffWorkspace.tsx). */
export const STAFF_SECTIONS = ["overview", "outcomes", "navigator", "directory", "cases", "research", "yellowbook", "reports", "team"] as const;
export type StaffSectionId = (typeof STAFF_SECTIONS)[number];

export type RouteFocus = "consents" | "documents" | "files" | "handoffs" | "milestones" | "tasks" | "timeline" | "outcome" | "participant";

export type RouteParams = {
  section?: StaffSectionId;
  caseId?: string;
  caseNumber?: string;
  consentId?: string;
  documentId?: string;
  fileId?: string;
  handoffId?: string;
  participantId?: string;
  focus?: RouteFocus;
};

export type AppRoute = { screen: AppScreen; params?: RouteParams };

export type AccountRole = "client" | "admin" | "researcher";
export type NavContext = {
  /** The signed-in account, or null when signed out. */
  account: { role: AccountRole; specialistRole?: string | null } | null;
  /** Staff role from /api/auth/me (staff_memberships). Falls back to the legacy mapping. */
  staffRole?: StaffRole | null;
};

export function staffRoleFor(ctx: NavContext): StaffRole | null {
  if (!ctx.account || ctx.account.role === "client") return null;
  return ctx.staffRole ?? legacyStaffRole(ctx.account);
}

/** The staff workspace screen this account opens (admins and everyone else use different shells). */
export function workspaceScreen(ctx: NavContext): AppScreen {
  return ctx.account?.role === "admin" ? "admin-dashboard" : "researcher-analytics";
}

export function workspaceRoute(ctx: NavContext, section: StaffSectionId, params: Omit<RouteParams, "section"> = {}): AppRoute {
  return { screen: workspaceScreen(ctx), params: { ...params, section } };
}

// ── URL form (?screen=…&case=…) ─────────────────────────────────────────────
const PARAM_KEYS: Record<keyof RouteParams, string> = { section: "section", caseId: "case", caseNumber: "caseNumber", consentId: "consent", documentId: "document", fileId: "file", handoffId: "handoff", participantId: "participant", focus: "focus" };

export function routeToSearch(route: AppRoute): string {
  const search = new URLSearchParams({ screen: route.screen });
  for (const [key, name] of Object.entries(PARAM_KEYS) as Array<[keyof RouteParams, string]>) {
    const value = route.params?.[key];
    if (value) search.set(name, String(value));
  }
  return `?${search.toString()}`;
}

export function routeFromSearch(search: string): AppRoute | null {
  const query = new URLSearchParams(search);
  const screen = query.get("screen");
  if (!screen || !(APP_SCREENS as readonly string[]).includes(screen)) return null;
  const params: RouteParams = {};
  for (const [key, name] of Object.entries(PARAM_KEYS) as Array<[keyof RouteParams, string]>) {
    const value = query.get(name);
    if (value) (params as Record<string, string>)[key] = value;
  }
  if (params.section && !(STAFF_SECTIONS as readonly string[]).includes(params.section)) delete params.section;
  return { screen: screen as AppScreen, params: Object.keys(params).length ? params : undefined };
}

export function sameRoute(a: AppRoute, b: AppRoute) {
  return routeToSearch(a) === routeToSearch(b);
}

// ── Menu ───────────────────────────────────────────────────────────────────
export type NavIcon =
  | "home" | "search" | "map" | "greenbook" | "aor" | "saved" | "status" | "emergency" | "county" | "guided" | "coverage"
  | "profile" | "notifications" | "history" | "consent"
  | "caseload" | "handoffs" | "work" | "care" | "intake" | "outcomes" | "reports" | "research" | "encounter" | "directory" | "team" | "portal"
  | "settings" | "about" | "privacy" | "terms" | "feedback";

export type NavItem = { id: string; icon: NavIcon; label: { en: string; es: string }; route: AppRoute };
export type NavGroup = { id: "find" | "account" | "staff" | StaffStageId | "staff-tools" | "app"; title: { en: string; es: string }; items: NavItem[] };

const item = (id: string, icon: NavIcon, en: string, es: string, route: AppRoute): NavItem => ({ id, icon, label: { en, es }, route });

/**
 * The menu, grouped the same way everywhere: Find help → My account → Staff
 * workspace → App. Each entry opens a flow that already exists; staff entries
 * appear only when the role holds the capability that flow needs.
 */
export function navGroups(ctx: NavContext): NavGroup[] {
  const groups: NavGroup[] = [];
  groups.push({
    id: "find",
    title: { en: "Find help", es: "Buscar ayuda" },
    items: [
      item("home", "home", "Home", "Inicio", { screen: "home" }),
      item("search", "search", "Find help", "Buscar ayuda", { screen: "search-results" }),
      item("map", "map", "Map", "Mapa", { screen: "map" }),
      item("greenbook", "greenbook", "GreenBook", "GreenBook", { screen: "client-directory" }),
      item("aor", "aor", "Ask for help (AOR)", "Pedir ayuda (AOR)", { screen: "gethelp" }),
      item("saved", "saved", "Saved", "Guardados", { screen: "favorites" }),
      item("status", "status", "Check referral status", "Revisar mi referencia", { screen: "referral-status" }),
      item("guided", "guided", "Start here (guided)", "Empezar aquí (guiado)", { screen: "guided-entry" }),
      item("emergency", "emergency", "Emergency resources", "Recursos de emergencia", { screen: "emergency-directory" }),
      item("county", "county", "County resource directory", "Directorio del condado", { screen: "county-directory" }),
      item("coverage", "coverage", "Coverage updates (Medi-Cal)", "Novedades de cobertura (Medi-Cal)", { screen: "coverage-updates" }),
    ],
  });

  const account = ctx.account;
  const accountItems: NavItem[] = [
    item("profile", "profile", account ? "My profile" : "Sign in or create a profile", account ? "Mi perfil" : "Entrar o crear un perfil", { screen: "client-profile" }),
    item("notifications", "notifications", "Notifications", "Notificaciones", { screen: "notifications" }),
  ];
  if (account?.role === "client") {
    accountItems.push(
      item("history", "history", "My referrals", "Mis referencias", { screen: "referral-history" }),
      item("consent", "consent", "Consent choices", "Mis consentimientos", { screen: "client-profile", params: { focus: "consents" } }),
    );
  }
  groups.push({ id: "account", title: { en: "My account", es: "Mi cuenta" }, items: accountItems });

  for (const group of staffNavGroups(ctx)) groups.push(group);
  groups.push({
    id: "app",
    title: { en: "App", es: "Aplicación" },
    items: [
      item("settings", "settings", "Settings and more", "Ajustes y más", { screen: "more" }),
      item("feedback", "feedback", "Feedback", "Comentarios", { screen: "feedback" }),
      item("about", "about", "About ZipShift", "Acerca de ZipShift", { screen: "about" }),
      item("privacy", "privacy", "Privacy notice", "Aviso de privacidad", { screen: "privacy" }),
      item("terms", "terms", "Terms of use", "Términos de uso", { screen: "terms" }),
    ],
  });
  return groups;
}


// ── Staff stages ────────────────────────────────────────────────────────────
/**
 * The staff side is organised by where a person is in the journey, so a
 * worker always knows what comes next: New intake → Screening & consent →
 * Referral & handoff → Follow-up → Outcome & closure. The staff home and the
 * staff menu both read this one list.
 */
export const STAFF_STAGES = ["intake", "screening", "referral", "followup", "closure"] as const;
export type StaffStageId = (typeof STAFF_STAGES)[number];
export const STAFF_STAGE_TITLES: Record<StaffStageId, { en: string; es: string; step: number }> = {
  intake: { en: "New intake", es: "Nueva admisión", step: 1 },
  screening: { en: "Screening and consent", es: "Evaluación y consentimiento", step: 2 },
  referral: { en: "Referral and handoff", es: "Referencia y traspaso", step: 3 },
  followup: { en: "Follow-up", es: "Seguimiento", step: 4 },
  closure: { en: "Outcome and closure", es: "Resultado y cierre", step: 5 },
};

/** Staff menu: Staff home, then one group per stage, then admin tools. Each entry needs its capability. */
export function staffNavGroups(ctx: NavContext): NavGroup[] {
  const role = staffRoleFor(ctx);
  if (!role) return [];
  const has = (capability: Capability) => can(role, capability);
  const byStage: Record<StaffStageId, NavItem[]> = { intake: [], screening: [], referral: [], followup: [], closure: [] };
  if (has("case.update") && has("handoff.create")) byStage.intake.push(item("intake", "intake", "Start a new intake", "Empezar una admisión", { screen: "staff-intake" }));
  if (has("case.view")) byStage.intake.push(item("caseload", "caseload", "Open my caseload", "Abrir mis casos", workspaceRoute(ctx, "navigator")));
  if (has("case.update")) byStage.screening.push(item("care", "care", "Collect consent and sign forms", "Recoger consentimiento y firmar", { screen: "care-coordination", params: { focus: "documents" } }));
  if (has("encounter.note")) byStage.screening.push(item("encounter", "encounter", "Write an encounter note", "Escribir una nota de encuentro", workspaceRoute(ctx, "yellowbook")));
  if (has("handoff.respond") || has("handoff.create")) byStage.referral.push(item("handoffs", "handoffs", "Review handoffs (in and out)", "Revisar traspasos (entrantes y salientes)", { screen: "specialist-dashboard", params: { focus: "handoffs" } }));
  if (has("case.update")) byStage.referral.push(item("care-handoff", "care", "Send a warm handoff", "Enviar un traspaso", { screen: "care-coordination", params: { focus: "handoffs" } }));
  if (has("case.update") || has("outcome.record")) byStage.followup.push(item("work", "work", "Work through follow-ups", "Hacer seguimientos", { screen: "referrals-dispatch" }));
  if (has("case.update")) byStage.followup.push(item("tasks", "work", "Check case tasks", "Revisar tareas del caso", { screen: "care-coordination", params: { focus: "tasks" } }));
  if (has("outcome.record")) byStage.closure.push(item("record-outcome", "outcomes", "Record an outcome", "Registrar un resultado", workspaceRoute(ctx, "cases", { focus: "outcome" })));
  if (has("reports.aggregate") || has("outcome.record")) byStage.closure.push(item("outcomes", "outcomes", "Review outcomes and CA-510", "Ver resultados y CA-510", workspaceRoute(ctx, "outcomes")));

  const groups: NavGroup[] = [{ id: "staff", title: { en: "Staff workspace", es: "Espacio del personal" }, items: [item("staff-home", "portal", "Staff home", "Inicio del personal", { screen: "staff-home" })] }];
  for (const stage of STAFF_STAGES) {
    if (!byStage[stage].length) continue;
    const t = STAFF_STAGE_TITLES[stage];
    groups.push({ id: stage, title: { en: `${t.step} · ${t.en}`, es: `${t.step} · ${t.es}` }, items: byStage[stage] });
  }
  const tools: NavItem[] = [];
  if (has("reports.aggregate")) tools.push(item("reports", "reports", "Run reports and exports", "Informes y exportaciones", workspaceRoute(ctx, "reports")));
  if (has("research.study") || has("research.enroll")) tools.push(item("research", "research", "Manage research studies", "Estudios de investigación", workspaceRoute(ctx, "research")));
  // Suggest-only roles propose changes from a listing; stewards and partner intake edit records.
  const directoryScope = capabilityScope(role, "directory.edit");
  if (directoryScope === "all" || directoryScope === "own_agency") tools.push(item("directory", "directory", "Keep the directory current", "Cuidar el directorio", workspaceRoute(ctx, "directory")));
  if (has("admin.manage")) tools.push(item("team", "team", "Manage team and agencies", "Equipo y agencias", workspaceRoute(ctx, "team")));
  tools.push(item("portal", "portal", "All workspaces", "Todos los espacios", { screen: "role-portal" }));
  groups.push({ id: "staff-tools", title: { en: "Admin tools", es: "Herramientas" }, items: tools });
  return groups;
}

// ── Notifications → where they lead ─────────────────────────────────────────
export type { NotificationLink };

export type NotificationInput = { id: string; title: string; message: string; createdAt: number; link?: NotificationLink | null };
export type NotificationCategory = "privacy" | "consent" | "referral" | "care" | "documents" | "staff";
export type NotificationAction = "review" | "sign" | "view-status" | "view" | "record-outcome" | "open";

export type NotificationTarget = {
  category: NotificationCategory;
  action: NotificationAction;
  route: AppRoute;
  /** True when the exact record could not be targeted and the route is the nearest real screen. */
  approximate?: boolean;
};

export const NOTIFICATION_ACTION_LABELS: Record<NotificationAction, { en: string; es: string }> = {
  review: { en: "Review", es: "Revisar" },
  sign: { en: "Sign", es: "Firmar" },
  "view-status": { en: "View status", es: "Ver estado" },
  view: { en: "View", es: "Ver" },
  "record-outcome": { en: "Record outcome", es: "Registrar resultado" },
  open: { en: "Open", es: "Abrir" },
};

/** "ZS-1042 · something" → "ZS-1042" (older servers send the case number first in the message). */
function leadingCaseNumber(message: string) {
  const first = message.split(" · ")[0]?.trim();
  return first && /^[A-Z]{1,5}-?[A-Z0-9-]{2,}$/.test(first) ? first : undefined;
}
function trailingCaseNumber(message: string) {
  const parts = message.split(" · ");
  const last = parts[parts.length - 1]?.trim();
  return parts.length > 1 && last && /^[A-Z]{1,5}-?[A-Z0-9-]{2,}$/.test(last) ? last : undefined;
}

/** Reads the link the server sends, or works it out from the id for older payloads. */
export function notificationLink(notification: NotificationInput): NotificationLink {
  if (notification.link) return notification.link;
  const { id, message } = notification;
  const tail = (prefix: string) => id.slice(prefix.length);
  if (id.startsWith("privacy-notice")) return { kind: "privacy" };
  if (id.startsWith("consent-agreement")) return { kind: "consent", consentId: id };
  if (id.startsWith("care-handoff-")) return { kind: "care-handoff", handoffId: tail("care-handoff-"), caseNumber: leadingCaseNumber(message) };
  if (id.startsWith("care-document-")) return { kind: "care-document", documentId: tail("care-document-"), caseNumber: leadingCaseNumber(message) };
  if (id.startsWith("care-file-")) return { kind: "care-file", fileId: tail("care-file-"), caseNumber: leadingCaseNumber(message) };
  if (id.startsWith("care-signature-")) return { kind: "care-file", signed: true, caseNumber: leadingCaseNumber(message) };
  if (id.startsWith("care-milestone-")) return { kind: "care-milestone", caseNumber: leadingCaseNumber(message) };
  if (id.startsWith("care-task-")) return { kind: "care-task", caseNumber: leadingCaseNumber(message) };
  if (id.startsWith("follow-up-")) return { kind: "follow-up", caseId: tail("follow-up-").replace(/-\d+$/, ""), caseNumber: leadingCaseNumber(message) };
  if (id.startsWith("research-retention-")) return { kind: "research", topic: "retention", participantId: tail("research-retention-") };
  if (id.startsWith("research-consent-expiry-")) return { kind: "research", topic: "consent" };
  if (id.startsWith("research-phq9-safety-")) return { kind: "research", topic: "safety" };
  if (id.startsWith("staff-notice-")) return { kind: "staff-notice" };
  if (/care plan/i.test(notification.title)) return { kind: "care-plan", caseNumber: trailingCaseNumber(message) };
  return { kind: "referral", caseNumber: trailingCaseNumber(message) };
}

const clean = (params: RouteParams): RouteParams | undefined => {
  const entries = Object.entries(params).filter(([, value]) => value !== undefined && value !== "");
  return entries.length ? (Object.fromEntries(entries) as RouteParams) : undefined;
};

/** Where a notification card leads, and the action label it shows. */
export function notificationTarget(notification: NotificationInput, ctx: NavContext): NotificationTarget {
  const link = notificationLink(notification);
  switch (link.kind) {
    case "privacy":
      return { category: "privacy", action: "review", route: { screen: "privacy" } };
    case "consent":
      return { category: "consent", action: "review", route: { screen: "client-profile", params: clean({ focus: "consents", consentId: link.consentId }) }, approximate: !link.consentId };
    case "referral":
      return ctx.account?.role === "client"
        ? { category: "referral", action: "view-status", route: { screen: "referral-history", params: clean({ caseId: link.caseId, caseNumber: link.caseNumber, focus: "timeline" }) } }
        : { category: "referral", action: "view-status", route: { screen: "referral-status", params: clean({ caseNumber: link.caseNumber }) }, approximate: true };
    case "care-plan":
      // Clients have no appointment or document screen yet; the referral timeline is the nearest real one.
      return { category: "care", action: "view", route: { screen: "referral-history", params: clean({ caseId: link.caseId, caseNumber: link.caseNumber, focus: "timeline" }) }, approximate: true };
    case "care-handoff":
      return { category: "care", action: "review", route: { screen: "care-coordination", params: clean({ caseNumber: link.caseNumber, handoffId: link.handoffId, focus: "handoffs" }) } };
    case "care-document":
      return { category: "documents", action: "sign", route: { screen: "care-coordination", params: clean({ caseNumber: link.caseNumber, documentId: link.documentId, focus: "documents" }) } };
    case "care-file":
      return { category: "documents", action: link.signed ? "view" : "sign", route: { screen: "care-coordination", params: clean({ caseNumber: link.caseNumber, fileId: link.fileId, focus: "files" }) } };
    case "care-milestone":
      return { category: "care", action: "review", route: { screen: "care-coordination", params: clean({ caseNumber: link.caseNumber, focus: "milestones" }) } };
    case "care-task":
      return { category: "care", action: "review", route: { screen: "care-coordination", params: clean({ caseNumber: link.caseNumber, focus: "tasks" }) } };
    case "follow-up":
      return { category: "referral", action: "record-outcome", route: workspaceRoute(ctx, "cases", clean({ caseId: link.caseId, caseNumber: link.caseNumber, focus: "outcome" }) || {}) };
    case "research":
      return { category: "staff", action: "review", route: workspaceRoute(ctx, "research", clean({ participantId: link.participantId, focus: link.participantId ? "participant" : undefined }) || {}) };
    case "staff-notice":
      // No screen lists staff notices on their own yet; the notification centre is the nearest one.
      return { category: "staff", action: "open", route: { screen: "notifications" }, approximate: true };
  }
}
