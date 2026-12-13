import { useState } from "react";
import { Phone, Search } from "lucide-react";
import { REFERRAL_STATUS_COPY, normalizeReferralCode, type ReferralStatusResponse } from "../../../shared/referralStatus";
import { announce } from "../lib/a11y";

type Colors = { fg: string; subFg: string; borderColor: string; cardBg: string; bg: string };

const COPY = {
  en: {
    title: "Check my referral",
    intro: "Type the code you got when you asked for help. You don't need an account.",
    label: "Your referral code",
    placeholder: "CASE-2026-1A2B3C",
    check: "Check",
    checking: "Checking…",
    formatHint: "Codes look like CASE-2026-1A2B3C.",
    lastUpdated: "Last change",
    privacy: "We only show a short status. No names or notes are shown here.",
    tooMany: "Too many tries. Please wait a few minutes and try again.",
    offline: "We can't check right now. You can show your code at a partner office or call 211.",
    noPhone: "No phone or internet? Show this code at any partner office or shelter, or call 211.",
    call211: "Call 211",
  },
  es: {
    title: "Revisar mi referencia",
    intro: "Escriba el código que recibió cuando pidió ayuda. No necesita una cuenta.",
    label: "Su código de referencia",
    placeholder: "CASE-2026-1A2B3C",
    check: "Revisar",
    checking: "Revisando…",
    formatHint: "Los códigos se ven así: CASE-2026-1A2B3C.",
    lastUpdated: "Último cambio",
    privacy: "Solo mostramos un estado corto. Aquí no se muestran nombres ni notas.",
    tooMany: "Demasiados intentos. Espere unos minutos y vuelva a intentar.",
    offline: "No podemos revisar ahora. Puede mostrar su código en una oficina asociada o llamar al 211.",
    noPhone: "¿Sin teléfono ni internet? Muestre este código en cualquier oficina asociada o refugio, o llame al 211.",
    call211: "Llamar al 211",
  },
} as const;

/** Referral status by code, no account needed (brief (c)5). */
export default function ReferralStatusCheck({ language, initialCode, colors }: { language: "en" | "es"; initialCode?: string | null; colors: Colors }) {
  const copy = COPY[language];
  const [code, setCode] = useState(initialCode || "");
  const [state, setState] = useState<"idle" | "checking" | "done" | "limited" | "error">("idle");
  const [result, setResult] = useState<ReferralStatusResponse | null>(null);
  const { fg, subFg, borderColor, cardBg, bg } = colors;

  const check = async () => {
    const trimmed = code.trim();
    if (!trimmed) return;
    setState("checking");
    try {
      // The server answers the same way for a mistyped code and an unknown one.
      const lookup = normalizeReferralCode(trimmed) ?? trimmed.slice(0, 40);
      const response = await fetch(`/api/referrals/status/${encodeURIComponent(lookup)}`, { credentials: "omit", cache: "no-store" });
      if (response.status === 429) { setState("limited"); announce(copy.tooMany); return; }
      if (!response.ok) { setState("error"); return; }
      const body = await response.json() as ReferralStatusResponse;
      setResult(body);
      setState("done");
      announce(REFERRAL_STATUS_COPY[language][body.status].title);
    } catch {
      setState("error");
    }
  };

  const statusCopy = result ? REFERRAL_STATUS_COPY[language][result.status] : null;
  return (
    <section aria-labelledby="zs-referral-status-title" data-referral-status style={{ padding: 16 }}>
      <h2 id="zs-referral-status-title" style={{ margin: "0 0 6px", fontSize: 20, fontWeight: 800, color: fg }}>{copy.title}</h2>
      <p style={{ margin: "0 0 14px", fontSize: 15, color: subFg, lineHeight: 1.5 }}>{copy.intro}</p>
      <form onSubmit={(event) => { event.preventDefault(); void check(); }}>
        <label htmlFor="zs-referral-code" style={{ display: "block", fontWeight: 700, fontSize: 14, color: fg, marginBottom: 6 }}>{copy.label}</label>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input id="zs-referral-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder={copy.placeholder} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} aria-describedby="zs-referral-code-hint"
            style={{ flex: "1 1 200px", minHeight: 48, padding: "10px 12px", borderRadius: 10, border: `1px solid ${borderColor}`, background: cardBg, color: fg, fontSize: 18, fontFamily: "ui-monospace, monospace", letterSpacing: 0.5 }} />
          <button type="submit" disabled={state === "checking" || !code.trim()} style={{ minHeight: 48, padding: "10px 18px", borderRadius: 10, border: "none", background: "var(--zs-color-brand)", color: "var(--zs-theme-on-primary)", fontWeight: 800, fontSize: 15, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6 }}><Search size={16} aria-hidden="true" />{state === "checking" ? copy.checking : copy.check}</button>
        </div>
        <p id="zs-referral-code-hint" style={{ margin: "6px 0 0", fontSize: 13, color: subFg }}>{copy.formatHint}</p>
      </form>
      <div aria-live="polite">
        {state === "done" && statusCopy && result && <div data-referral-result={result.status} style={{ marginTop: 16, padding: 14, borderRadius: 12, border: `2px solid ${result.status === "not_found" ? borderColor : "var(--zs-color-success-text)"}`, background: bg }}>
          <div style={{ fontSize: 17, fontWeight: 800, color: fg }}>{statusCopy.title}</div>
          <p style={{ margin: "6px 0 0", fontSize: 15, color: fg, lineHeight: 1.5 }}>{statusCopy.body}</p>
          {result.lastUpdated && <p style={{ margin: "6px 0 0", fontSize: 13, color: subFg }}>{copy.lastUpdated}: {new Date(`${result.lastUpdated}T12:00:00Z`).toLocaleDateString(language === "es" ? "es-US" : "en-US", { month: "long", day: "numeric", year: "numeric" })}</p>}
        </div>}
        {state === "limited" && <p role="alert" style={{ marginTop: 14, fontSize: 14, color: "var(--zs-color-danger-text)" }}>{copy.tooMany}</p>}
        {state === "error" && <p role="alert" style={{ marginTop: 14, fontSize: 14, color: "var(--zs-color-danger-text)" }}>{copy.offline}</p>}
      </div>
      <p style={{ margin: "16px 0 8px", fontSize: 13, color: subFg, lineHeight: 1.5 }}>{copy.privacy}</p>
      <p style={{ margin: "0 0 10px", fontSize: 14, color: fg, lineHeight: 1.5 }}>{copy.noPhone}</p>
      <a href="tel:211" style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, padding: "8px 14px", borderRadius: 10, border: "2px solid var(--zs-color-success-text)", color: "var(--zs-color-success-text)", fontWeight: 800, fontSize: 15, textDecoration: "none" }}><Phone size={16} aria-hidden="true" /> {copy.call211}</a>
    </section>
  );
}
