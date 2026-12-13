import { useState, type FormEvent, type ReactNode } from "react";
import { Compass, LogOut, Menu, X } from "lucide-react";
import { NAV_ICONS } from "../nav/AppNav";
import { sameRoute, staffNavGroups, type AppRoute, type NavContext } from "../../lib/routes";

/**
 * Staff side of the shared kit. Every staff screen uses the same three parts:
 *
 *   StaffShell       the blue sidebar grouped by stage (New intake → … → Outcome)
 *   StaffPageHeader  eyebrow, title, one plain sentence, actions
 *   StaffForm        step header, helper text, inline errors, fixed action bar
 *
 * The shell is wrapped in .zs-scope-blue, so it stays ZipShift blue even if a
 * staff screen is opened from GreenBook.
 */
type Lang = "en" | "es";
const COPY = {
  en: { menu: "Staff menu", open: "Open staff menu", close: "Close staff menu", publicSite: "Public site", signOut: "Sign out", stepOf: (a: number, b: number) => `Step ${a} of ${b}`, fix: "Fix the highlighted fields to continue.", saving: "Saving…" },
  es: { menu: "Menú del personal", open: "Abrir el menú del personal", close: "Cerrar el menú", publicSite: "Sitio público", signOut: "Cerrar sesión", stepOf: (a: number, b: number) => `Paso ${a} de ${b}`, fix: "Corrija los campos marcados para continuar.", saving: "Guardando…" },
};

function isCurrent(route: AppRoute, current: AppRoute) {
  if (route.params) return sameRoute(route, current) || (route.screen === current.screen && route.params.section !== undefined && route.params.section === current.params?.section && !route.params.focus);
  return route.screen === current.screen;
}

export function StaffShell({ ctx, language, current, onNavigate, onPublicSite, onSignOut, displayName, roleLabel, children }: {
  ctx: NavContext;
  language: Lang;
  current: AppRoute;
  onNavigate: (route: AppRoute) => void;
  onPublicSite: () => void;
  onSignOut?: () => void;
  displayName?: string;
  roleLabel?: string;
  children: ReactNode;
}) {
  const t = COPY[language];
  const [open, setOpen] = useState(false);
  const go = (route: AppRoute) => { setOpen(false); onNavigate(route); };
  return (
    <div className="zs-staff-shell zs-staff zs-scope-blue" data-staff-shell>
      <div className="zs-staff-topbar">
        <button type="button" className="zs-staff-topbar__menu" aria-label={t.open} aria-expanded={open} aria-controls="zs-staff-sidebar" onClick={() => setOpen(true)}><Menu size={22} aria-hidden="true" /></button>
        <strong>ZipShift</strong>
        <span className="zs-staff-topbar__role">{roleLabel}</span>
      </div>
      {open ? <div className="zs-nav-backdrop zs-staff-backdrop" aria-hidden="true" onClick={() => setOpen(false)} /> : null}
      <aside id="zs-staff-sidebar" className="zs-staff-sidebar" data-open={open || undefined} aria-label={t.menu}>
        <div className="zs-staff-sidebar__brand">
          <div><strong>ZipShift</strong><span className="zs-staff-sidebar__caption">{roleLabel?.toUpperCase()}</span></div>
          <button type="button" className="zs-staff-sidebar__close" aria-label={t.close} onClick={() => setOpen(false)}><X size={20} aria-hidden="true" /></button>
        </div>
        <nav aria-label={t.menu}>
          {staffNavGroups(ctx).map((group) => (
            <div key={group.id} className="zs-staff-nav-group" data-staff-group={group.id} role="group" aria-labelledby={`zs-staff-g-${group.id}`}>
              <p id={`zs-staff-g-${group.id}`} className="zs-staff-sidebar__caption">{group.title[language]}</p>
              <ul>
                {group.items.map((entry) => {
                  const Icon = NAV_ICONS[entry.icon];
                  const active = isCurrent(entry.route, current);
                  return (
                    <li key={entry.id}>
                      <button type="button" className="zs-staff-nav-item" data-nav-item={entry.id} aria-current={active ? "page" : undefined} onClick={() => go(entry.route)}>
                        <Icon size={18} aria-hidden="true" /><span>{entry.label[language]}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        <div className="zs-staff-sidebar__foot">
          {displayName ? <p className="zs-staff-sidebar__who">{displayName}</p> : null}
          <button type="button" className="zs-staff-nav-item" onClick={() => { setOpen(false); onPublicSite(); }}><Compass size={18} aria-hidden="true" /><span>{t.publicSite}</span></button>
          {onSignOut ? <button type="button" className="zs-staff-nav-item" onClick={onSignOut}><LogOut size={18} aria-hidden="true" /><span>{t.signOut}</span></button> : null}
        </div>
      </aside>
      <div className="zs-staff-main">{children}</div>
    </div>
  );
}

export function StaffPageHeader({ eyebrow, title, subtitle, actions, id }: { eyebrow?: string; title: string; subtitle?: ReactNode; actions?: ReactNode; id?: string }) {
  return (
    <header className="zs-staff-header">
      <div>
        {eyebrow ? <p className="zs-eyebrow">{eyebrow}</p> : null}
        <h1 id={id} tabIndex={-1}>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {actions ? <div className="zs-btn-row">{actions}</div> : null}
    </header>
  );
}

/**
 * The one staff form pattern: a step header, one plain sentence of help,
 * inline errors under each field, and an action bar fixed to the bottom.
 * Pass `errors` keyed by field name; StaffField shows the matching message.
 */
export function StaffForm({ step, total, title, helper, language = "en", errorSummary, busy, submitLabel, onSubmit, secondary, children, id }: {
  step?: number;
  total?: number;
  title: string;
  helper?: ReactNode;
  language?: Lang;
  errorSummary?: string | null;
  busy?: boolean;
  submitLabel: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  secondary?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  const t = COPY[language];
  const headingId = `${id ?? title.replace(/\W+/g, "-").toLowerCase()}-title`;
  return (
    <form className="zs-staff-form zs-card" aria-labelledby={headingId} noValidate onSubmit={onSubmit} data-staff-form>
      <div className="zs-staff-form__head">
        {step && total ? <p className="zs-eyebrow">{t.stepOf(step, total)}</p> : null}
        <h2 id={headingId} className="zs-card__title">{title}</h2>
        {helper ? <p className="zs-staff-form__helper">{helper}</p> : null}
      </div>
      {errorSummary ? <p className="zs-notice zs-notice--error" role="alert">{errorSummary}</p> : null}
      <div className="zs-stack">{children}</div>
      <div className="zs-action-bar">
        {secondary}
        <button type="submit" className="zs-btn zs-btn--primary" disabled={busy}>{busy ? t.saving : submitLabel}</button>
      </div>
    </form>
  );
}

export function StaffField({ label, name, hint, error, children }: { label: string; name: string; hint?: string; error?: string | null; children: (props: { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string }) => ReactNode }) {
  const id = `staff-field-${name}`;
  const described = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div className="zs-field" data-invalid={error ? true : undefined}>
      <label htmlFor={id}>{label}</label>
      {hint ? <span id={`${id}-hint`} className="zs-field__hint">{hint}</span> : null}
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": described })}
      {error ? <span id={`${id}-error`} className="zs-field__error" role="alert">{error}</span> : null}
    </div>
  );
}
