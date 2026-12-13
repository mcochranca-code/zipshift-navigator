import { WifiOff } from "lucide-react";
import { offlineMessage } from "../lib/offline";

/** "You're offline, showing listings as of <date>" (brief (c)9). */
export default function OfflineBanner({ language, asOf }: { language: "en" | "es"; asOf: string | null }) {
  return (
    <div role="status" data-offline-banner style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 16px", background: "var(--zs-color-warning-soft)", color: "var(--zs-color-warning-text)", fontSize: 14, fontWeight: 700, borderBottom: "1px solid var(--zs-color-warning-soft)" }}>
      <WifiOff size={16} aria-hidden="true" />
      <span>{offlineMessage(asOf, language)}</span>
    </div>
  );
}
