import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { KeyRound, ShieldCheck } from "lucide-react";

/**
 * Staff sign-in pieces shared by the staff workspace and the invite / reset links:
 * required MFA enrollment (TOTP + recovery codes), the second sign-in step, and
 * accepting an invite. The server enforces all of it; these screens only guide.
 */

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const text = await response.text();
  let parsed: any = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { throw new Error("The server returned an unexpected response."); }
  if (!response.ok) throw new Error(parsed?.error || "Request failed.");
  return parsed as T;
}

const card = "w-full max-w-md rounded-2xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-8 shadow-sm";
const input = "mt-1.5 w-full rounded-lg border border-[var(--zs-color-border)] px-3 py-2.5 outline-none focus:border-brand";
const primary = "w-full rounded-lg bg-brand px-4 py-3 text-sm font-bold text-white transition hover:bg-[var(--zs-theme-primary-strong)] disabled:cursor-not-allowed disabled:opacity-60";

export function StaffAuthShell({ children }: { children: React.ReactNode }) {
  return <div className="zs-scope-blue zs-auth-shell">{children}</div>;
}

/** Required for every staff account: scan, confirm a code, save the ten recovery codes. */
export function MfaEnrollment({ onDone }: { onDone: () => void }) {
  const [secret, setSecret] = useState("");
  const [qr, setQr] = useState("");
  const [code, setCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    postJson<{ secret: string; otpauthUri: string }>("/api/auth/mfa/enroll", {})
      .then(async (data) => { setSecret(data.secret); setQr(await QRCode.toDataURL(data.otpauthUri, { margin: 1, width: 200 })); })
      .catch((err) => setError(err instanceof Error ? err.message : "Unable to start two-step sign-in setup."));
  }, []);

  const activate = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(null);
    try { setRecoveryCodes((await postJson<{ recoveryCodes: string[] }>("/api/auth/mfa/activate", { code })).recoveryCodes); }
    catch (err) { setError(err instanceof Error ? err.message : "That code did not work."); }
    finally { setBusy(false); }
  };

  if (recoveryCodes) {
    return <div className={card}>
      <ShieldCheck className="text-brand" aria-hidden="true" />
      <h1 className="mt-3 text-2xl font-black text-[var(--zs-theme-text)]">Save your recovery codes</h1>
      <p className="mt-2 text-sm leading-6 text-[var(--zs-theme-muted)]">Each code signs you in once if you lose your phone. They are shown only now. Keep them somewhere safe and private.</p>
      <ul className="mt-4 grid grid-cols-2 gap-2 rounded-lg bg-[var(--zs-theme-surface-muted)] p-4 font-mono text-sm" aria-label="Recovery codes">{recoveryCodes.map((item) => <li key={item}>{item}</li>)}</ul>
      <button type="button" onClick={onDone} className={`${primary} mt-6`}>I saved my codes — continue</button>
    </div>;
  }

  return <form onSubmit={activate} className={card}>
    <KeyRound className="text-brand" aria-hidden="true" />
    <h1 className="mt-3 text-2xl font-black text-[var(--zs-theme-text)]">Set up two-step sign-in</h1>
    <p className="mt-2 text-sm leading-6 text-[var(--zs-theme-muted)]">Staff accounts need an authenticator app (such as Google Authenticator, Microsoft Authenticator, or 1Password). Scan the code, then enter the 6-digit number it shows.</p>
    {error && <div role="alert" className="mt-4 rounded-lg border border-[color-mix(in_srgb,var(--zs-color-danger)_35%,transparent)] bg-[var(--zs-color-danger-soft)] p-3 text-sm text-[var(--zs-color-danger-text)]">{error}</div>}
    {qr ? <img src={qr} alt="QR code for your authenticator app" className="mx-auto mt-5 h-48 w-48" /> : !error && <p className="mt-5 text-center text-sm text-[var(--zs-theme-muted)]">Preparing your code…</p>}
    {secret && <p className="mt-3 break-all text-center font-mono text-xs text-[var(--zs-theme-muted)]">Can't scan? Enter this key: {secret}</p>}
    <label className="mt-5 block text-sm font-semibold text-[var(--zs-theme-text)]">6-digit code<input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} className={input} /></label>
    <button disabled={busy || !secret} className={`${primary} mt-6`}>{busy ? "Checking…" : "Turn on two-step sign-in"}</button>
  </form>;
}

/** Second sign-in step after a correct password. */
export function MfaChallenge({ challenge, onDone, onCancel }: { challenge: string; onDone: () => void; onCancel: () => void }) {
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(null);
    try { await postJson("/api/auth/mfa/verify", useRecovery ? { challenge, recoveryCode: code } : { challenge, code }); onDone(); }
    catch (err) { setError(err instanceof Error ? err.message : "That code did not work."); }
    finally { setBusy(false); }
  };
  return <form onSubmit={submit} className={card}>
    <h1 className="text-2xl font-black text-[var(--zs-theme-text)]">Enter your sign-in code</h1>
    <p className="mt-2 text-sm text-[var(--zs-theme-muted)]">{useRecovery ? "Enter one of your saved recovery codes. Each works once." : "Open your authenticator app and enter the 6-digit code for ZipShift."}</p>
    {error && <div role="alert" className="mt-4 rounded-lg border border-[color-mix(in_srgb,var(--zs-color-danger)_35%,transparent)] bg-[var(--zs-color-danger-soft)] p-3 text-sm text-[var(--zs-color-danger-text)]">{error}</div>}
    <label className="mt-5 block text-sm font-semibold text-[var(--zs-theme-text)]">{useRecovery ? "Recovery code" : "6-digit code"}<input required autoFocus inputMode={useRecovery ? "text" : "numeric"} autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} className={input} /></label>
    <button disabled={busy} className={`${primary} mt-6`}>{busy ? "Checking…" : "Verify"}</button>
    <button type="button" onClick={() => { setUseRecovery(!useRecovery); setCode(""); }} className="mt-3 w-full text-sm font-semibold text-[var(--zs-theme-primary-strong)] underline">{useRecovery ? "Use my authenticator app" : "Use a recovery code"}</button>
    <button type="button" onClick={onCancel} className="mt-2 w-full rounded-lg border border-[var(--zs-color-border)] px-4 py-3 text-sm font-semibold text-[var(--zs-theme-muted)] hover:bg-[var(--zs-theme-surface-muted)]">Back</button>
  </form>;
}

type InvitePreview = { email: string; displayName: string; roleLabel: string; agencyName: string; expiresAt: number };

/** Opened from the emailed invite link (?invite=...). */
export function InviteAccept({ token, onFinished }: { token: string; onFinished: () => void }) {
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<"form" | "mfa" | "done">("form");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(`/api/invites/${encodeURIComponent(token)}`, { credentials: "include" })
      .then(async (response) => { const body = await response.json().catch(() => ({})); if (!response.ok) throw new Error(body?.error || "This invite link is not valid."); setInvite(body.invite); setName(body.invite.displayName || ""); })
      .catch((err) => setError(err instanceof Error ? err.message : "This invite link is not valid."));
  }, [token]);

  const accept = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(null);
    try { await postJson("/api/invites/accept", { token, displayName: name, password }); setStage("mfa"); }
    catch (err) { setError(err instanceof Error ? err.message : "Unable to accept the invite."); }
    finally { setBusy(false); }
  };

  if (stage === "mfa") return <StaffAuthShell><MfaEnrollment onDone={() => setStage("done")} /></StaffAuthShell>;
  if (stage === "done") return <StaffAuthShell><div className={card}><ShieldCheck className="text-brand" aria-hidden="true" /><h1 className="mt-3 text-2xl font-black text-[var(--zs-theme-text)]">You're all set</h1><p className="mt-2 text-sm text-[var(--zs-theme-muted)]">Your staff account is ready. Sign in from the staff portal from now on.</p><button type="button" onClick={onFinished} className={`${primary} mt-6`}>Continue to ZipShift</button></div></StaffAuthShell>;
  return <StaffAuthShell><form onSubmit={accept} className={card}>
    <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--zs-theme-primary-strong)]">ZipShift staff invite</p>
    <h1 className="mt-2 text-2xl font-black text-[var(--zs-theme-text)]">Create your staff account</h1>
    {invite && <p className="mt-2 text-sm leading-6 text-[var(--zs-theme-muted)]">You were invited as <strong>{invite.roleLabel}</strong> at <strong>{invite.agencyName}</strong> ({invite.email}). The link works once and expires {new Date(invite.expiresAt).toLocaleString()}.</p>}
    {error && <div role="alert" className="mt-4 rounded-lg border border-[color-mix(in_srgb,var(--zs-color-danger)_35%,transparent)] bg-[var(--zs-color-danger-soft)] p-3 text-sm text-[var(--zs-color-danger-text)]">{error}</div>}
    {invite && <>
      <label className="mt-5 block text-sm font-semibold text-[var(--zs-theme-text)]">Your name<input required minLength={2} maxLength={100} value={name} onChange={(event) => setName(event.target.value)} className={input} /></label>
      <label className="mt-4 block text-sm font-semibold text-[var(--zs-theme-text)]">Choose a password<input required minLength={12} type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} className={input} placeholder="At least 12 characters, letters and numbers" /></label>
      <button disabled={busy} className={`${primary} mt-6`}>{busy ? "Creating…" : "Create account"}</button>
    </>}
  </form></StaffAuthShell>;
}

/** Opened from an admin-issued reset link (?reset=...). The person chooses their own password. */
export function PasswordResetLink({ token, onFinished }: { token: string; onFinished: () => void }) {
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    try { const result = await postJson<{ message: string }>("/api/auth/reset-password", { token, password }); setMessage(result.message); }
    catch (err) { setError(err instanceof Error ? err.message : "Unable to reset the password."); }
  };
  return <StaffAuthShell><form onSubmit={submit} className={card}>
    <h1 className="text-2xl font-black text-[var(--zs-theme-text)]">Choose a new password</h1>
    {error && <div role="alert" className="mt-4 rounded-lg border border-[color-mix(in_srgb,var(--zs-color-danger)_35%,transparent)] bg-[var(--zs-color-danger-soft)] p-3 text-sm text-[var(--zs-color-danger-text)]">{error}</div>}
    {message ? <><p role="status" className="mt-4 text-sm text-[var(--zs-theme-text)]">{message}</p><button type="button" onClick={onFinished} className={`${primary} mt-6`}>Continue</button></> : <>
      <label className="mt-5 block text-sm font-semibold text-[var(--zs-theme-text)]">New password<input required minLength={12} type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} className={input} /></label>
      <button className={`${primary} mt-6`}>Save password</button>
    </>}
  </form></StaffAuthShell>;
}

/** Routes ?invite= and ?reset= links; returns null when neither is present. */
export function StaffAccountLink() {
  const params = new URLSearchParams(window.location.search);
  const invite = params.get("invite");
  const reset = params.get("reset");
  const finish = () => window.location.replace("/");
  if (invite) return <InviteAccept token={invite} onFinished={finish} />;
  if (reset) return <PasswordResetLink token={reset} onFinished={finish} />;
  return null;
}
