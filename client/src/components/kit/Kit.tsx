import type { ButtonHTMLAttributes, ElementType, ReactNode } from "react";
import { AlertTriangle, ChevronRight, Inbox, Info, Loader2 } from "lucide-react";

/**
 * ZipShift shared component set. Styles live in client/src/styles/zs-kit.css
 * and draw only on the section-theme tokens, so a screen built from these
 * parts is blue everywhere and green inside GreenBook without extra code.
 *
 * Card · ListRow · SectionHeader · Button · Badge · StatePanel · Notice · Field
 * plus Page (screen body). Step screens use FlowHeader from flow/FlowChrome.
 */

export function Page({ children, wide = false, staff = false, className = "", ...rest }: { children: ReactNode; wide?: boolean; staff?: boolean; className?: string; [data: `data-${string}`]: string | boolean | undefined }) {
  return (
    <div className={`zs-page zs-theme-fade ${staff ? "zs-staff" : ""} ${className}`.trim()} {...rest}>
      <div className={`zs-page__body ${wide ? "zs-page__body--wide" : ""}`.trim()}>{children}</div>
    </div>
  );
}

export function Card({ children, as: Tag = "section", tone, className = "", ...rest }: { children: ReactNode; as?: ElementType; tone?: "selected" | "flat" | "accent" | "hero"; className?: string; id?: string; "aria-labelledby"?: string; "aria-label"?: string; [data: `data-${string}`]: string | boolean | undefined }) {
  return <Tag className={`zs-card ${tone ? `zs-card--${tone}` : ""} ${className}`.trim()} {...rest}>{children}</Tag>;
}

export function SectionHeader({ title, id, action, onAction, level = 2 }: { title: string; id?: string; action?: string; onAction?: () => void; level?: 2 | 3 }) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <div className="zs-section-h">
      <Heading id={id} className="zs-section-h__title">{title}</Heading>
      {action && onAction ? <button type="button" className="zs-section-h__action" onClick={onAction}>{action}</button> : null}
    </div>
  );
}

type RowProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  meta?: ReactNode;
  action?: ReactNode;
  chevron?: boolean;
  unread?: boolean;
  onClick?: () => void;
  href?: string;
  ariaLabel?: string;
  trailing?: ReactNode;
  [data: `data-${string}`]: string | boolean | undefined;
};

/** One row of a list. A button when it has onClick, a link with href, otherwise static. */
export function ListRow({ title, subtitle, icon, meta, action, chevron, unread, onClick, href, ariaLabel, trailing, ...data }: RowProps) {
  const body = (
    <>
      {icon ? <span className="zs-list-row__icon" aria-hidden="true">{icon}</span> : null}
      <span className="zs-list-row__text">
        <span className="zs-list-row__title">{title}</span>
        {subtitle ? <span className="zs-list-row__sub">{subtitle}</span> : null}
      </span>
      {meta ? <span className="zs-list-row__meta">{meta}</span> : null}
      {unread ? <span className="zs-unread-dot" aria-hidden="true" /> : null}
      {action ? <span className="zs-list-row__action">{action}</span> : null}
      {trailing}
      {chevron ? <ChevronRight className="zs-list-row__chevron" size={18} aria-hidden="true" /> : null}
    </>
  );
  const common = { className: "zs-list-row", "data-unread": unread || undefined, "aria-label": ariaLabel, ...data };
  if (href) return <a href={href} {...common}>{body}</a>;
  if (onClick) return <button type="button" onClick={onClick} {...common}>{body}</button>;
  return <div {...common}>{body}</div>;
}

export function List({ children, gap = false, label }: { children: ReactNode; gap?: boolean; label?: string }) {
  return <ul className={`zs-list ${gap ? "zs-list--gap" : ""}`.trim()} aria-label={label}>{children}</ul>;
}

type ButtonTone = "primary" | "secondary" | "ghost" | "danger" | "success" | "success-outline";
export function Button({ tone = "primary", size, block, className = "", children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: ButtonTone; size?: "sm"; block?: boolean }) {
  return <button type="button" className={`zs-btn zs-btn--${tone} ${size ? `zs-btn--${size}` : ""} ${block ? "zs-btn--block" : ""} ${className}`.trim()} {...rest}>{children}</button>;
}

export function Badge({ tone, children }: { tone?: "success" | "warning" | "danger" | "neutral"; children: ReactNode }) {
  return <span className={`zs-badge ${tone ? `zs-badge--${tone}` : ""}`.trim()}>{children}</span>;
}

/** Loading, empty, error and info states, all the same shape. */
export function StatePanel({ kind, title, body, icon, action }: { kind: "loading" | "empty" | "error" | "info"; title: string; body?: ReactNode; icon?: ReactNode; action?: ReactNode }) {
  const glyph = icon ?? (kind === "loading" ? <Loader2 className="zs-spin" size={26} /> : kind === "error" ? <AlertTriangle size={26} /> : kind === "info" ? <Info size={26} /> : <Inbox size={26} />);
  return (
    <section className={`zs-state zs-state--${kind}`} data-state={kind} role={kind === "loading" ? "status" : kind === "error" ? "alert" : undefined} aria-busy={kind === "loading" || undefined}>
      <span className="zs-state__icon" aria-hidden="true">{glyph}</span>
      <h2 className="zs-state__title">{title}</h2>
      {body ? <p className="zs-state__body">{body}</p> : null}
      {action}
    </section>
  );
}

export function Notice({ tone, children }: { tone?: "success" | "error" | "warning"; children: ReactNode }) {
  return <p className={`zs-notice ${tone ? `zs-notice--${tone}` : ""}`.trim()} role={tone === "error" ? "alert" : "status"}>{children}</p>;
}

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return <label className="zs-field">{label}{children}{hint ? <span className="zs-field__hint">{hint}</span> : null}</label>;
}
