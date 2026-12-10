import { MessageSquare, Phone, ShieldCheck } from "lucide-react";
import { DV_HOTLINE, DV_HOTLINE_COPY } from "../../../shared/sensitiveLocations";

/**
 * Hotline-only card shown instead of domestic-violence and other sensitive
 * locations (Privacy 5). It never shows an address.
 */
export default function DvHotlineCard({ language, compact = false }: { language: "en" | "es"; compact?: boolean }) {
  const copy = DV_HOTLINE_COPY[language];
  return (
    <aside data-dv-hotline aria-labelledby="zs-dv-hotline-title" style={{ margin: compact ? "8px 0" : "8px 16px 16px", padding: "14px", borderRadius: 12, border: "2px solid var(--zs-color-accent-purple)", background: "var(--zs-theme-primary-soft)", color: "var(--zs-theme-text)" }}>
      <h2 id="zs-dv-hotline-title" style={{ margin: "0 0 6px", fontSize: 16, fontWeight: 800, display: "flex", alignItems: "center", gap: 6 }}><ShieldCheck size={18} aria-hidden="true" />{copy.title}</h2>
      {!compact && <p style={{ margin: "0 0 10px", fontSize: 14, lineHeight: 1.5 }}>{copy.body}</p>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <a href={DV_HOTLINE.tel} style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, padding: "8px 14px", borderRadius: 10, background: "var(--zs-color-accent-purple)", color: "var(--zs-theme-on-primary)", fontWeight: 800, fontSize: 15, textDecoration: "none" }}><Phone size={16} aria-hidden="true" />{copy.call}</a>
        <a href={DV_HOTLINE.sms} style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, padding: "8px 14px", borderRadius: 10, border: "2px solid var(--zs-color-accent-purple)", color: "var(--zs-color-accent-purple)", fontWeight: 800, fontSize: 15, textDecoration: "none" }}><MessageSquare size={16} aria-hidden="true" />{copy.text}</a>
      </div>
      <p style={{ margin: "10px 0 0", fontSize: 13, fontWeight: 700 }}>{copy.emergency}</p>
      {!compact && <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--zs-theme-muted)" }}>{copy.note}</p>}
    </aside>
  );
}
