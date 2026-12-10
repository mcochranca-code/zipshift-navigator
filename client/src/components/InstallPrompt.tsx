import { useEffect, useState } from "react";
import { Download, X } from "lucide-react";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const DISMISS_KEY = "zipshift.installPrompt.dismissed";
const COPY = {
  en: { title: "Keep ZipShift on your phone", body: "It opens faster and works without internet, using the last saved list.", add: "Add to home screen", later: "Not now" },
  es: { title: "Guarde ZipShift en su teléfono", body: "Abre más rápido y funciona sin internet, con la última lista guardada.", add: "Agregar a la pantalla de inicio", later: "Ahora no" },
} as const;

/**
 * A quiet, dismissible install offer (brief (c)9). It only appears when the
 * browser says the app can be installed AND the person has already used it
 * (opened a listing), and "Not now" hides it for the rest of the session.
 */
export default function InstallPrompt({ language, engaged }: { language: "en" | "es"; engaged: boolean }) {
  const [deferred, setDeferred] = useState<InstallEvent | null>(null);
  const [dismissed, setDismissed] = useState(() => { try { return sessionStorage.getItem(DISMISS_KEY) === "1"; } catch { return false; } });
  useEffect(() => {
    const onPrompt = (event: Event) => { event.preventDefault(); setDeferred(event as InstallEvent); };
    const onInstalled = () => setDeferred(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);
  if (!deferred || dismissed || !engaged) return null;
  const copy = COPY[language];
  const hide = () => { setDismissed(true); try { sessionStorage.setItem(DISMISS_KEY, "1"); } catch { /* ignore */ } };
  return (
    <aside data-install-prompt aria-labelledby="zs-install-title" style={{ position: "relative", margin: "0 0 16px", padding: "12px 44px 12px 14px", borderRadius: 12, border: "1px solid var(--zs-color-border)", background: "var(--zs-theme-primary-soft)", color: "var(--zs-theme-primary-strong)" }}>
      <h2 id="zs-install-title" style={{ margin: "0 0 2px", fontSize: 14, fontWeight: 800 }}>{copy.title}</h2>
      <p style={{ margin: "0 0 8px", fontSize: 13, lineHeight: 1.4 }}>{copy.body}</p>
      <button type="button" onClick={async () => { await deferred.prompt(); await deferred.userChoice.catch(() => undefined); setDeferred(null); hide(); }} style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 40, padding: "6px 12px", borderRadius: 8, border: "1px solid var(--zs-theme-primary-strong)", background: "var(--zs-theme-surface)", color: "var(--zs-theme-primary-strong)", fontWeight: 800, fontSize: 13, cursor: "pointer" }}><Download size={14} aria-hidden="true" />{copy.add}</button>
      <button type="button" onClick={hide} aria-label={copy.later} title={copy.later} style={{ position: "absolute", top: 6, right: 6, minWidth: 36, minHeight: 36, border: "none", background: "transparent", color: "var(--zs-theme-primary-strong)", cursor: "pointer" }}><X size={16} aria-hidden="true" /></button>
    </aside>
  );
}
