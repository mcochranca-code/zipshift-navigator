import type { ReactNode, RefObject } from "react";
import type { LucideIcon } from "lucide-react";
import { Bell, BookOpen, HeartPulse, Bookmark, BriefcaseBusiness, ClipboardCheck, ClipboardList, Compass, FileBarChart2, FileText, FlaskConical, FolderKanban, Handshake, HeartHandshake, Home as HomeIcon, Info, Landmark, LayoutDashboard, ListChecks, Map, MessageSquare, NotebookPen, ScrollText, Search, Settings, ShieldAlert, ShieldCheck, Sparkles, UserCircle, UsersRound, X } from "lucide-react";
import { navGroups, sameRoute, type AppRoute, type NavContext, type NavIcon } from "../../lib/routes";

/**
 * The app menu: the phone drawer (hamburger) and the desktop sidebar.
 * Both are wrapped in `.zs-scope-blue`, so they keep the blue ZipShift theme
 * even inside GreenBook, where only the content area turns green.
 * Entries come from `navGroups()` (lib/routes.ts) and are filtered by role.
 */

export const NAV_ICONS: Record<NavIcon, LucideIcon> = {
  home: HomeIcon, search: Search, map: Map, greenbook: BookOpen, aor: MessageSquare, saved: Bookmark, status: ClipboardList,
  emergency: ShieldAlert, county: Landmark, guided: Sparkles, coverage: HeartPulse, profile: UserCircle, notifications: Bell, history: ListChecks, consent: ShieldCheck,
  caseload: UsersRound, handoffs: Handshake, work: BriefcaseBusiness, care: HeartHandshake, intake: ClipboardCheck, outcomes: FileBarChart2,
  reports: LayoutDashboard, research: FlaskConical, encounter: NotebookPen, directory: FolderKanban, team: Settings, portal: Compass,
  settings: Settings, about: Info, privacy: ShieldCheck, terms: FileText, feedback: ScrollText,
};

type Lang = "en" | "es";

const COPY = {
  en: { menu: "Navigation menu", close: "Close menu", sidebar: "Navigator sidebar", navigator: "Navigator", unread: "unread", guest: "Hello there", signedIn: "Signed in", signIn: "Sign in", view: "View profile", expand: "Expand Navigator menu", collapse: "Collapse Navigator menu" },
  es: { menu: "Menú de navegación", close: "Cerrar menú", sidebar: "Menú lateral", navigator: "Navegador", unread: "sin leer", guest: "Hola", signedIn: "Sesión iniciada", signIn: "Iniciar sesión", view: "Ver perfil", expand: "Abrir el menú", collapse: "Cerrar el menú" },
};

function isCurrent(item: AppRoute, current: AppRoute) {
  if (item.params) return sameRoute(item, current);
  return item.screen === current.screen && (!current.params?.focus || current.screen !== "client-profile");
}

function NavList({ ctx, language, current, onNavigate, notificationCount, compact = false }: { ctx: NavContext; language: Lang; current: AppRoute; onNavigate: (route: AppRoute) => void; notificationCount: number; compact?: boolean }) {
  const t = COPY[language];
  return (
    <>
      {navGroups(ctx).map((group) => (
        <div key={group.id} className="zs-nav-group" data-nav-group={group.id} role="group" aria-labelledby={`zs-nav-${compact ? "side" : "drawer"}-${group.id}`}>
          <p id={`zs-nav-${compact ? "side" : "drawer"}-${group.id}`} className="zs-nav-group__title">{group.title[language]}</p>
          <ul>
            {group.items.map((entry) => {
              const Icon = NAV_ICONS[entry.icon];
              const label = entry.label[language];
              const active = isCurrent(entry.route, current);
              const badge = entry.id === "notifications" && notificationCount > 0 ? notificationCount : 0;
              return (
                <li key={entry.id}>
                  <button type="button" className={`zs-nav-item ${active ? "active" : ""}`.trim()} data-nav-item={entry.id} aria-current={active ? "page" : undefined} aria-label={badge ? `${label}, ${badge} ${t.unread}` : undefined} title={compact ? label : undefined} data-tooltip={compact ? label : undefined} onClick={() => onNavigate(entry.route)}>
                    <Icon size={20} strokeWidth={1.9} aria-hidden="true" />
                    <span className="zs-nav-item__label">{label}</span>
                    {badge ? <b className="zs-nav-item__badge" aria-hidden="true">{badge > 9 ? "9+" : badge}</b> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </>
  );
}

export function AppNavDrawer({ drawerRef, ctx, language, current, onNavigate, onClose, notificationCount, displayName, roleLabel, onProfile, children }: {
  drawerRef: RefObject<HTMLDivElement | null>;
  ctx: NavContext;
  language: Lang;
  current: AppRoute;
  onNavigate: (route: AppRoute) => void;
  onClose: () => void;
  notificationCount: number;
  displayName?: string | null;
  roleLabel?: string | null;
  onProfile: () => void;
  /** Language and accessibility switches. */
  children?: ReactNode;
}) {
  const t = COPY[language];
  return (
    <>
      <div className="zs-nav-backdrop zipshift-mobile-drawer-backdrop" aria-hidden="true" onClick={onClose} />
      <div ref={drawerRef} className="zs-nav-drawer zs-scope-blue zipshift-mobile-drawer" data-theme-scope="blue" role="dialog" aria-modal="true" aria-label={t.menu}>
        <div className="zs-nav-drawer__head">
          <div className="zs-nav-drawer__brand">
            <div><strong>ZipShift</strong><small>{t.navigator.toUpperCase()}</small></div>
            <button type="button" className="zs-nav-drawer__close" onClick={onClose} aria-label={t.close}><X size={22} aria-hidden="true" /></button>
          </div>
          <div className="zs-nav-drawer__who">
            <span className="zs-nav-drawer__who-avatar" aria-hidden="true">{displayName ? displayName.slice(0, 1).toUpperCase() : <UserCircle size={22} />}</span>
            <div><strong>{displayName || t.guest}</strong>{roleLabel ? <small>{t.signedIn} · {roleLabel}</small> : null}</div>
            <button type="button" onClick={onProfile}>{displayName ? t.view : t.signIn}</button>
          </div>
        </div>
        <nav aria-label={language === "es" ? "Menú" : "Menu"}>
          <NavList ctx={ctx} language={language} current={current} onNavigate={onNavigate} notificationCount={notificationCount} />
        </nav>
        {children ? <div className="zs-nav-drawer__prefs">{children}</div> : null}
      </div>
    </>
  );
}

export function AppSidebar({ ctx, language, current, onNavigate, notificationCount, collapsed, onToggle, displayName, roleLabel, onProfile, profileLabel }: {
  ctx: NavContext;
  language: Lang;
  current: AppRoute;
  onNavigate: (route: AppRoute) => void;
  notificationCount: number;
  collapsed: boolean;
  onToggle: () => void;
  displayName?: string | null;
  roleLabel: string;
  onProfile: () => void;
  profileLabel: string;
}) {
  const t = COPY[language];
  return (
    <aside className={`zipshift-desktop-sidebar zs-scope-blue zs-app-sidebar ${collapsed ? "is-collapsed" : ""}`.trim()} data-theme-scope="blue" aria-label={t.sidebar}>
      <div className="zipshift-sidebar-top">
        <div className="zipshift-sidebar-brand"><strong className="zs-app-sidebar__word">ZipShift</strong><span aria-hidden="true"><Compass size={22} /></span></div>
        <button type="button" className="zipshift-sidebar-toggle" onClick={onToggle} aria-expanded={!collapsed} aria-label={collapsed ? t.expand : t.collapse}><span aria-hidden="true">{collapsed ? "→" : "←"}</span></button>
      </div>
      <div className="zipshift-sidebar-caption">{t.navigator.toUpperCase()}</div>
      <nav aria-label={t.navigator}>
        <NavList ctx={ctx} language={language} current={current} onNavigate={onNavigate} notificationCount={notificationCount} compact={collapsed} />
      </nav>
      <div className="zipshift-sidebar-profile">
        <div className="zipshift-sidebar-avatar" aria-hidden="true">{displayName?.slice(0, 1).toUpperCase() || "Z"}</div>
        <div><strong>{displayName || "ZipShift"}</strong><small>{roleLabel}</small></div>
        <button type="button" onClick={onProfile}>{profileLabel}</button>
      </div>
    </aside>
  );
}
