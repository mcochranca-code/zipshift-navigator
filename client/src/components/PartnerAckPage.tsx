import { useEffect, useState } from "react";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import { DECLINE_REASON_LABELS, type DeclineReason } from "../../../shared/handoffs";

type AckReferral = {
  referralCode: string;
  serviceRequested: string | null;
  sendingAgency: string | null;
  state: string;
  expiresAt: number;
  actions: Array<"acknowledge" | "accept" | "decline">;
  declineReasons: DeclineReason[];
  note: string;
};

const ACTION_LABELS = { acknowledge: "Acknowledge receipt", accept: "Accept", decline: "Decline" } as const;

/**
 * Receiving-agency acknowledgement for an agency that is not on ZipShift
 * (spec §2). Opened from a signed, single-use link (/?ack=…) that expires in 7
 * days. Shows the referral code, the service requested and the sending agency,
 * and no client identifiers. The packet opens only after signing in.
 */
export default function PartnerAckPage({ token, fetcher = fetch }: { token: string; fetcher?: typeof fetch }) {
  const [referral, setReferral] = useState<AckReferral | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [reason, setReason] = useState<DeclineReason | "">("");
  const [saving, setSaving] = useState(false);
  const path = `/api/handoff-ack/${encodeURIComponent(token)}`;

  useEffect(() => {
    let active = true;
    fetcher(path, { credentials: "omit" })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error((body as { error?: string }).error || "This link is not valid.");
        if (active) setReferral((body as { referral: AckReferral }).referral);
      })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : "This link is not valid."); });
    return () => { active = false; };
  }, [path, fetcher]);

  const act = async (action: "acknowledge" | "accept" | "decline") => {
    if (action === "decline" && !reason) { setError("Choose a reason before declining."); return; }
    setSaving(true); setError("");
    try {
      const response = await fetcher(path, { method: "POST", credentials: "omit", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, reason: action === "decline" ? reason : undefined }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((body as { error?: string }).error || "That did not go through.");
      setDone(`Recorded: ${(body as { recorded?: string }).recorded ?? ACTION_LABELS[action]}. This link has now been used.`);
      setReferral((body as { referral: AckReferral }).referral);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not go through.");
    } finally {
      setSaving(false);
    }
  };

  return <main id="main-content" className="mx-auto max-w-xl px-4 py-10 text-[var(--zs-theme-text)]" aria-labelledby="ack-title">
    <p className="text-xs font-black uppercase tracking-[.18em] text-[var(--zs-theme-primary)]">ZipShift referral</p>
    <h1 id="ack-title" className="mt-1 text-2xl font-black">Referral acknowledgement</h1>
    <p className="mt-2 flex items-start gap-2 text-sm text-[var(--zs-theme-muted)]"><ShieldCheck size={16} aria-hidden="true" className="mt-0.5 shrink-0" />This page shows no client details. Sign in to ZipShift to open the referral packet.</p>
    {error && <p role="alert" className="mt-4 rounded-lg border border-[color-mix(in_srgb,var(--zs-color-danger)_35%,transparent)] bg-[var(--zs-color-danger-soft)] p-3 text-sm font-semibold text-[var(--zs-color-danger-text)]">{error}</p>}
    {done && <p role="status" className="mt-4 rounded-lg border border-[var(--zs-color-border)] bg-[var(--zs-theme-primary-soft)] p-3 text-sm font-semibold text-[var(--zs-theme-primary-strong)]"><CheckCircle2 size={16} aria-hidden="true" className="mr-1 inline" />{done}</p>}
    {referral && <section className="mt-5 rounded-xl border border-[var(--zs-color-border)] bg-[var(--zs-theme-surface)] p-5">
      <dl className="grid gap-3 text-sm">
        <div><dt className="text-xs font-black uppercase text-[var(--zs-theme-muted)]">Referral code</dt><dd className="font-mono text-base font-bold">{referral.referralCode}</dd></div>
        <div><dt className="text-xs font-black uppercase text-[var(--zs-theme-muted)]">Service requested</dt><dd>{referral.serviceRequested || "Not recorded"}</dd></div>
        <div><dt className="text-xs font-black uppercase text-[var(--zs-theme-muted)]">Sending agency</dt><dd>{referral.sendingAgency || "Not recorded"}</dd></div>
        <div><dt className="text-xs font-black uppercase text-[var(--zs-theme-muted)]">Status</dt><dd>{referral.state}</dd></div>
      </dl>
      {referral.actions.length > 0 && <div className="mt-5 space-y-3">
        {referral.actions.includes("decline") && <label className="block text-sm font-bold">Reason, if you decline
          <select value={reason} onChange={(event) => setReason(event.target.value as DeclineReason | "")} className="mt-1 block w-full rounded-lg border border-[var(--zs-color-border-strong)] px-3 py-2 text-sm font-normal">
            <option value="">Choose a reason</option>
            {referral.declineReasons.map((item) => <option key={item} value={item}>{DECLINE_REASON_LABELS[item]}</option>)}
          </select>
        </label>}
        <div className="flex flex-wrap gap-2">{referral.actions.map((action) => <button key={action} type="button" disabled={saving} onClick={() => void act(action)} className={action === "decline" ? "rounded-lg border border-[color-mix(in_srgb,var(--zs-color-danger)_35%,transparent)] px-4 py-2 text-sm font-bold text-[var(--zs-color-danger-text)]" : "rounded-lg bg-[var(--zs-theme-primary)] px-4 py-2 text-sm font-bold text-white"}>{ACTION_LABELS[action]}</button>)}</div>
        <p className="text-xs text-[var(--zs-theme-muted)]">{referral.note} It expires on {new Date(referral.expiresAt).toLocaleDateString()}.</p>
      </div>}
    </section>}
  </main>;
}
