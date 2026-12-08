/**
 * Referral status lookup by code, no account needed (brief (c)5, C3, C5).
 *
 * A person who chose "No phone — I'll check back with my code" can look up
 * where their referral stands. The answer is deliberately coarse: one of four
 * states plus the day it last changed. It never carries a name, a provider,
 * a note, or anything else from the case.
 *
 * Invalid codes and unknown codes get the exact same answer ("not_found"), so
 * the endpoint can't be used to tell a well-formed code from a real one.
 */

/** Codes look like CASE-2026-1A2B3C (see createCase in server/index.ts). */
export const REFERRAL_CODE_PATTERN = /^CASE-\d{4}-[0-9A-F]{6}$/;
/** Anything longer than this is never a code; it is not even sent to the database. */
export const REFERRAL_CODE_MAX_LENGTH = 40;

export const REFERRAL_LOOKUP_STATUSES = ["received", "in_progress", "outcome_recorded", "not_found"] as const;
export type ReferralLookupStatus = (typeof REFERRAL_LOOKUP_STATUSES)[number];

export type ReferralStatusResponse = {
  status: ReferralLookupStatus;
  /** Calendar day (UTC, YYYY-MM-DD) the referral last changed; null when not found. */
  lastUpdated: string | null;
};

/** The single response used for both malformed and unknown codes. */
export const NOT_FOUND_RESPONSE: ReferralStatusResponse = Object.freeze({ status: "not_found", lastUpdated: null }) as ReferralStatusResponse;

/**
 * Normalizes what a person typed (spaces, lower case, a missing dash, an
 * O typed for a 0) into the stored form. Returns null when it can't be a code.
 */
export function normalizeReferralCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  if (input.length > REFERRAL_CODE_MAX_LENGTH * 2) return null;
  const compact = input.toUpperCase().replace(/[\s_.–—-]+/g, "");
  const match = compact.match(/^CASE(\d{4})([0-9A-FO]{6})$/);
  if (!match) return null;
  const code = `CASE-${match[1]}-${match[2].replaceAll("O", "0")}`;
  return REFERRAL_CODE_PATTERN.test(code) ? code : null;
}

/** Maps a case row onto the coarse public status. Unknown values read as "received". */
export function coarseReferralStatus(row: { status?: unknown; access_outcome?: unknown }): Exclude<ReferralLookupStatus, "not_found"> {
  const outcome = typeof row.access_outcome === "string" ? row.access_outcome.trim() : "";
  if (outcome) return "outcome_recorded";
  switch (row.status) {
    case "completed":
    case "denied":
    case "closed":
      return "outcome_recorded";
    case "in_progress":
    case "pending":
      return "in_progress";
    default:
      return "received";
  }
}

/** Day-level date only: the exact time a case changed is not shown. */
export function lastUpdatedDay(value: unknown): string | null {
  const millis = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  if (!Number.isFinite(millis) || millis <= 0) return null;
  return new Date(millis).toISOString().slice(0, 10);
}

export function referralStatusFromRow(row: { status?: unknown; access_outcome?: unknown; updated_at?: unknown } | undefined | null): ReferralStatusResponse {
  if (!row) return { ...NOT_FOUND_RESPONSE };
  return { status: coarseReferralStatus(row), lastUpdated: lastUpdatedDay(row.updated_at) };
}

/** Plain-language labels for the client screen. */
export const REFERRAL_STATUS_COPY: Record<"en" | "es", Record<ReferralLookupStatus, { title: string; body: string }>> = {
  en: {
    received: { title: "We got your request", body: "No one has picked it up yet. Staff usually start within 1 to 2 work days." },
    in_progress: { title: "Someone is working on it", body: "Staff are working on your request. You can check back here any time." },
    outcome_recorded: { title: "There is an update", body: "Staff wrote down what happened. To hear what it says, show your code at a partner office or call 211." },
    not_found: { title: "We can't find that code", body: "Check each letter and number. You can also show the code at a partner office or call 211 for help." },
  },
  es: {
    received: { title: "Recibimos su solicitud", body: "Nadie la ha tomado todavía. El personal suele empezar en 1 a 2 días hábiles." },
    in_progress: { title: "Alguien la está atendiendo", body: "El personal está trabajando en su solicitud. Puede volver a revisar aquí cuando quiera." },
    outcome_recorded: { title: "Hay una novedad", body: "El personal anotó lo que pasó. Para saber qué dice, muestre su código en una oficina asociada o llame al 211." },
    not_found: { title: "No encontramos ese código", body: "Revise cada letra y número. También puede mostrar el código en una oficina asociada o llamar al 211." },
  },
};
