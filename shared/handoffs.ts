/**
 * Handoff state machine and its mappings (staff workflow spec §2, PR 3; addendum M-2).
 *
 * Shared by the API (which enforces it) and the client (which only uses it to
 * label states and offer the next allowed actions). ZipShift is an
 * informatics-based intervention strategy that supports navigators; nothing
 * here scores people or ranks providers.
 *
 *   draft → sent → received → accepted → contact_made → service_started ─┐
 *                     └─► declined(reason)    └─► dead_end(reason) ───────┤
 *   withdrawn(client|sender)  from any open state                         └─► closed(close_reason)
 *   lost_contact              from any open state, only after a timer is breached (never automatic)
 *
 * Every transition writes its own timestamp column once, appends a
 * `handoff_events` row, and derives (so nobody enters them twice) the
 * code-lookup status, the outcome-ledger entry, the FHIR SDOHCC Task status,
 * the HUD 4.20 referral result, and the CE/HMIS closure code.
 */

import type { AccessBarrier, AccessOutcome } from "./accessOutcomes";
import type { ReferralLookupStatus } from "./referralStatus";

// ── Types ───────────────────────────────────────────────────────────────────
/** The worker picks one. The research code is derived separately and stays provisional. */
export const HANDOFF_TYPES = ["self", "cold", "warm", "accompanied", "closed_loop"] as const;
export type HandoffType = (typeof HANDOFF_TYPES)[number];

export const HANDOFF_TYPE_LABELS: Record<HandoffType, { label: string; definition: string }> = {
  self: { label: "Self-referral with verified contact", definition: "The person gets verified contact information and makes contact themselves." },
  cold: { label: "Cold referral", definition: "The worker sends the referral or packet with no live connection." },
  warm: { label: "Warm handoff", definition: "A live, real-time connection between worker and receiver, with the person present or aware. It counts as warm even if it does not succeed." },
  accompanied: { label: "Accompanied", definition: "Warm, plus the worker goes with the person, in person or virtually." },
  closed_loop: { label: "Closed-loop referral", definition: "Sent to an onboarded partner under a documented status-return process." },
};

export function isHandoffType(value: unknown): value is HandoffType {
  return typeof value === "string" && (HANDOFF_TYPES as readonly string[]).includes(value);
}

/** Research codes (RtH B5). Derived, never typed, and provisional until the reliability gate is met. */
export const HANDOFF_RESEARCH_CODES = ["passive", "unverified", "warm", "closed_loop"] as const;
export type HandoffResearchCode = (typeof HANDOFF_RESEARCH_CODES)[number];

/**
 * Derives the research code from the app type. `self` and `cold` are passive
 * when the receiving service's eligibility and capacity were confirmed, and
 * unverified otherwise. `accompanied` codes as warm with a logged subtype.
 */
export function deriveResearchCode(type: HandoffType, verification: { eligibilityConfirmed?: boolean; capacityConfirmed?: boolean } = {}): { code: HandoffResearchCode; subtype: "accompanied" | null } {
  if (type === "warm") return { code: "warm", subtype: null };
  if (type === "accompanied") return { code: "warm", subtype: "accompanied" };
  if (type === "closed_loop") return { code: "closed_loop", subtype: null };
  const verified = Boolean(verification.eligibilityConfirmed) && Boolean(verification.capacityConfirmed);
  return { code: verified ? "passive" : "unverified", subtype: null };
}

// ── Reliability gate (owner decision 2026-12-09; addendum M-1) ──────────────
export const RELIABILITY_GATE = {
  statistic: "Cohen's κ",
  threshold: 0.7,
  rule: "point estimate ≥ .70, with the 95% CI reported",
  minimumDoubleCodedUnits: 30,
} as const;

export type ReliabilityStatus = "provisional" | "met" | "not_met";

/**
 * The handoff-type research code and the handoff outcome coding (closure codes,
 * HUD result, FHIR status) have not been through double-coding yet, so they
 * stay provisional. PR 6 adds the double-coding module that can change this.
 */
export const HANDOFF_CODE_RELIABILITY: ReliabilityStatus = "provisional";

export const PROVISIONAL_CODE_LABEL = "Provisional code — reliability not yet established (target κ ≥ .70, point estimate with 95% CI reported, at least 30 double-coded units)";
export const PROVISIONAL_CODE_SHORT = "Provisional code";

// ── States and reasons ──────────────────────────────────────────────────────
export const HANDOFF_STATES = ["draft", "sent", "received", "accepted", "declined", "contact_made", "service_started", "dead_end", "withdrawn", "lost_contact", "closed"] as const;
export type HandoffState = (typeof HANDOFF_STATES)[number];

export function isHandoffState(value: unknown): value is HandoffState {
  return typeof value === "string" && (HANDOFF_STATES as readonly string[]).includes(value);
}

/** States where the loop is still running. */
export const OPEN_HANDOFF_STATES: readonly HandoffState[] = ["draft", "sent", "received", "accepted", "contact_made"];
/** States that carry an outcome and wait for the sender to close the loop. */
export const OUTCOME_HANDOFF_STATES: readonly HandoffState[] = ["declined", "service_started", "dead_end", "withdrawn", "lost_contact"];

export const HANDOFF_STATE_LABELS: Record<HandoffState, string> = {
  draft: "Draft",
  sent: "Sent",
  received: "Received",
  accepted: "Accepted",
  declined: "Declined",
  contact_made: "Contact made",
  service_started: "Service started",
  dead_end: "Dead end",
  withdrawn: "Withdrawn",
  lost_contact: "Lost contact",
  closed: "Closed",
};

export const DECLINE_REASONS = ["capacity", "eligibility", "not_our_service", "could_not_reach", "client_declined", "other"] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];
export const DECLINE_REASON_LABELS: Record<DeclineReason, string> = {
  capacity: "No capacity",
  eligibility: "Not eligible",
  not_our_service: "Not our service",
  could_not_reach: "Could not reach the person",
  client_declined: "The person declined",
  other: "Other",
};

/** TE10 dead-end reasons. Capacity, eligibility and information failures stay distinct (C6). */
export const DEAD_END_REASONS = ["information", "capacity", "eligibility", "channel", "document", "transport", "timing", "safety", "technical", "other", "unresolved"] as const;
export type DeadEndReason = (typeof DEAD_END_REASONS)[number];
export const DEAD_END_REASON_LABELS: Record<DeadEndReason, string> = {
  information: "Wrong or missing information",
  capacity: "No capacity",
  eligibility: "Not eligible",
  channel: "Could not get through (phone, web, walk-in)",
  document: "Document requirement",
  transport: "Transport",
  timing: "Timing or hours",
  safety: "Safety",
  technical: "Technical problem",
  other: "Other",
  unresolved: "Unresolved",
};

export const WITHDRAWN_BY = ["client", "sender"] as const;
export type WithdrawnBy = (typeof WITHDRAWN_BY)[number];

export const CLOSE_REASONS = ["service_started", "declined", "dead_end", "withdrawn", "lost_contact", "entered_in_error"] as const;
export type CloseReason = (typeof CLOSE_REASONS)[number];

/** How a sender confirmed a step that happened off the platform. */
export const CONFIRMATION_METHODS = ["phone", "email", "in_person", "client_report"] as const;
export type ConfirmationMethod = (typeof CONFIRMATION_METHODS)[number];

/** Who may take a step. `sender_confirmed` = the sending side, recording a step it confirmed off-platform. */
export type TransitionActor = "sender" | "receiver" | "sender_confirmed" | "client";

type TransitionRule = { from: readonly HandoffState[]; to: HandoffState; actors: readonly TransitionActor[] };

const OPEN_AFTER_DRAFT: readonly HandoffState[] = ["sent", "received", "accepted", "contact_made"];

/** The complete set of allowed transitions. Anything not listed is refused (409). */
export const HANDOFF_TRANSITIONS: readonly TransitionRule[] = [
  { from: ["draft"], to: "sent", actors: ["sender"] },
  { from: ["sent"], to: "received", actors: ["receiver", "sender_confirmed"] },
  { from: ["received"], to: "accepted", actors: ["receiver", "sender_confirmed"] },
  { from: ["received"], to: "declined", actors: ["receiver", "sender_confirmed"] },
  { from: ["accepted"], to: "contact_made", actors: ["receiver", "sender", "client"] },
  { from: ["accepted", "contact_made"], to: "service_started", actors: ["receiver", "sender_confirmed"] },
  { from: ["accepted", "contact_made"], to: "dead_end", actors: ["receiver", "sender_confirmed"] },
  { from: OPEN_HANDOFF_STATES, to: "withdrawn", actors: ["sender"] },
  { from: OPEN_AFTER_DRAFT, to: "lost_contact", actors: ["sender"] },
  { from: OUTCOME_HANDOFF_STATES, to: "closed", actors: ["sender"] },
];

export function allowedTargets(from: HandoffState): HandoffState[] {
  return HANDOFF_TRANSITIONS.filter((rule) => rule.from.includes(from)).map((rule) => rule.to);
}

export function transitionRule(from: HandoffState, to: HandoffState): TransitionRule | null {
  return HANDOFF_TRANSITIONS.find((rule) => rule.to === to && rule.from.includes(from)) ?? null;
}

export function isAllowedTransition(from: HandoffState, to: HandoffState, actor?: TransitionActor) {
  const rule = transitionRule(from, to);
  return Boolean(rule) && (!actor || rule!.actors.includes(actor));
}

/**
 * A receiver who taps Accept or Decline on a handoff they have not yet
 * acknowledged gets two steps (received, then the decision), each with its own
 * event and timestamp. That is the only composite step.
 */
export function planTransitionSteps(from: HandoffState, to: HandoffState): HandoffState[] | null {
  if (transitionRule(from, to)) return [to];
  if (from === "sent" && (to === "accepted" || to === "declined")) return ["received", to];
  return null;
}

/** The one timestamp column each state sets. */
export const STATE_TIMESTAMP_COLUMN: Record<HandoffState, string> = {
  draft: "created_at",
  sent: "sent_at",
  received: "received_at",
  accepted: "accepted_at",
  declined: "declined_at",
  contact_made: "contact_made_at",
  service_started: "service_started_at",
  dead_end: "dead_end_at",
  withdrawn: "withdrawn_at",
  lost_contact: "lost_contact_at",
  closed: "closed_at",
};

export type TransitionInput = {
  to: HandoffState;
  reason: string | null;
  confirmation: ConfirmationMethod | null;
  barrier: AccessBarrier | null;
  occurredAt: number | null;
  idempotencyKey: string | null;
};

const IDEMPOTENCY = /^[A-Za-z0-9_.:-]{8,80}$/;

/**
 * Validates a transition body. Reasons are codes, never free text, so the
 * public lookup and the reports can never carry anything a person typed.
 * Decline and dead end without a reason → 400.
 */
export function parseTransitionInput(body: unknown, barriers: readonly string[]): { ok: true; value: TransitionInput } | { ok: false; error: string } {
  const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (!isHandoffState(input.to) || input.to === "draft") return { ok: false, error: "Choose the next step for this handoff." };
  const to = input.to;
  const reason = typeof input.reason === "string" ? input.reason : null;
  if (to === "declined" && !(DECLINE_REASONS as readonly string[]).includes(reason ?? "")) return { ok: false, error: "A decline needs a reason: capacity, eligibility, not our service, could not reach, client declined, or other." };
  if (to === "dead_end" && !(DEAD_END_REASONS as readonly string[]).includes(reason ?? "")) return { ok: false, error: "A dead end needs a reason (information, capacity, eligibility, channel, document, transport, timing, safety, technical, other, or unresolved)." };
  if (to === "withdrawn" && !(WITHDRAWN_BY as readonly string[]).includes(reason ?? "")) return { ok: false, error: "Say whether the person or the sender withdrew the referral." };
  if (to === "closed" && reason !== null && !(CLOSE_REASONS as readonly string[]).includes(reason)) return { ok: false, error: "Use a supported closing reason." };
  const confirmation = typeof input.confirmation === "string" && (CONFIRMATION_METHODS as readonly string[]).includes(input.confirmation) ? (input.confirmation as ConfirmationMethod) : null;
  if (input.confirmation !== undefined && input.confirmation !== null && !confirmation) return { ok: false, error: "Use phone, email, in person, or client report as the confirmation." };
  const barrier = typeof input.barrier === "string" && barriers.includes(input.barrier) ? (input.barrier as AccessBarrier) : null;
  let occurredAt: number | null = null;
  if (input.occurredAt !== undefined && input.occurredAt !== null && input.occurredAt !== "") {
    const value = Number(input.occurredAt);
    if (!Number.isFinite(value) || value <= 0) return { ok: false, error: "Enter a valid date for this step." };
    occurredAt = Math.round(value);
  }
  const idempotencyKey = typeof input.idempotencyKey === "string" && IDEMPOTENCY.test(input.idempotencyKey) ? input.idempotencyKey : null;
  if (input.idempotencyKey !== undefined && input.idempotencyKey !== null && !idempotencyKey) return { ok: false, error: "The idempotency key must be 8 to 80 letters, numbers, dots, colons, dashes or underscores." };
  const needsReason = to === "declined" || to === "dead_end" || to === "withdrawn" || to === "closed";
  return { ok: true, value: { to, reason: needsReason ? reason : null, confirmation, barrier, occurredAt, idempotencyKey } };
}

// ── Timers (business time; spec §2) ─────────────────────────────────────────
/** Business hours: Monday to Friday, 08:00–17:00 America/Los_Angeles. One business day = 9 business hours. */
export const BUSINESS_TIMEZONE = "America/Los_Angeles";
export const BUSINESS_DAY_START_HOUR = 8;
export const BUSINESS_DAY_END_HOUR = 17;
export const BUSINESS_HOURS_PER_DAY = BUSINESS_DAY_END_HOUR - BUSINESS_DAY_START_HOUR;

export type TimerSpec = { businessHours: number };
const days = (value: number): TimerSpec => ({ businessHours: value * BUSINESS_HOURS_PER_DAY });
const hours = (value: number): TimerSpec => ({ businessHours: value });

export type WorkItemKind = "acknowledge" | "decide" | "follow_up_contact" | "follow_up_service" | "close_loop" | "closure_prompt" | "directory_report";

/**
 * The step each state waits on, who owns it, and its timer (standard, urgent).
 * These are the spec defaults. Agency-configurable timers are held for later.
 */
export const STATE_TIMERS: Partial<Record<HandoffState, { kind: WorkItemKind; owner: "receiver" | "sender"; standard: TimerSpec; urgent: TimerSpec; waitsFor: string }>> = {
  sent: { kind: "acknowledge", owner: "receiver", standard: days(1), urgent: hours(4), waitsFor: "received" },
  received: { kind: "decide", owner: "receiver", standard: days(2), urgent: days(1), waitsFor: "accepted or declined" },
  accepted: { kind: "follow_up_contact", owner: "sender", standard: days(3), urgent: days(1), waitsFor: "contact made" },
  contact_made: { kind: "follow_up_service", owner: "sender", standard: days(14), urgent: days(14), waitsFor: "service started or dead end" },
};

/** Closure prompt: 30 calendar days after sending, the sender is asked to close the loop. Lost contact is suggested, never set. */
export const CLOSURE_PROMPT_DAYS = 30;
export const DAY_MS = 24 * 60 * 60 * 1000;
/** A breached timer moves the item to the top of the owner's list; at 2× it also reaches the supervisor's team queue. */
export const ESCALATION_MULTIPLIER = 2;

const zoneParts = new Map<string, Intl.DateTimeFormat>();
function localParts(ms: number, timeZone: string) {
  let format = zoneParts.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" });
    zoneParts.set(timeZone, format);
  }
  const parts = Object.fromEntries(format.formatToParts(new Date(ms)).map((part) => [part.type, part.value]));
  return { weekday: String(parts.weekday), hour: Number(parts.hour) % 24, minute: Number(parts.minute) };
}

const STEP_MS = 15 * 60 * 1000;

function isBusinessQuarter(ms: number, timeZone: string) {
  const { weekday, hour } = localParts(ms, timeZone);
  if (weekday === "Sat" || weekday === "Sun") return false;
  return hour >= BUSINESS_DAY_START_HOUR && hour < BUSINESS_DAY_END_HOUR;
}

/**
 * Adds business time to `start`, counting only weekday 08:00–17:00 local
 * minutes, in 15-minute steps (start is rounded up to the next quarter hour).
 * Holidays are not modeled.
 */
export function addBusinessTime(start: number, timer: TimerSpec, timeZone = BUSINESS_TIMEZONE): number {
  let remaining = Math.round(timer.businessHours * 4);
  let cursor = Math.ceil(start / STEP_MS) * STEP_MS;
  let guard = 0;
  while (remaining > 0 && guard < 200_000) {
    if (isBusinessQuarter(cursor, timeZone)) remaining -= 1;
    cursor += STEP_MS;
    guard += 1;
  }
  return cursor;
}

export function timerFor(state: HandoffState, priority: string | null | undefined) {
  const timer = STATE_TIMERS[state];
  if (!timer) return null;
  const urgent = priority === "urgent";
  return { ...timer, spec: urgent ? timer.urgent : timer.standard, urgent };
}

/** Due time and escalation time (2× the timer) for the step a state waits on. */
export function dueTimes(state: HandoffState, startedAt: number, priority: string | null | undefined, timeZone = BUSINESS_TIMEZONE) {
  const timer = timerFor(state, priority);
  if (!timer) return null;
  return {
    kind: timer.kind,
    owner: timer.owner,
    dueAt: addBusinessTime(startedAt, timer.spec, timeZone),
    escalateAt: addBusinessTime(startedAt, { businessHours: timer.spec.businessHours * ESCALATION_MULTIPLIER }, timeZone),
  };
}

// ── Mappings (spec §2 table; addendum M-2) ──────────────────────────────────
/**
 * CE/HMIS closure codes for the Stanislaus CSA (CA-510) comparison. The three
 * stages the addendum names (referral sent, referral accepted, service begun)
 * plus the closed and declined variants. Provisional until the gate is met.
 */
export const CE_CLOSURE_CODES = [
  "referral_sent",
  "referral_accepted",
  "service_begun",
  "declined_by_provider",
  "declined_by_client",
  "not_completed",
  "withdrawn_by_sender",
  "lost_contact",
] as const;
export type CeClosureCode = (typeof CE_CLOSURE_CODES)[number];

export const CE_CLOSURE_LABELS: Record<CeClosureCode, string> = {
  referral_sent: "Referral sent",
  referral_accepted: "Referral accepted",
  service_begun: "Service begun",
  declined_by_provider: "Closed: declined by provider",
  declined_by_client: "Closed: declined by client",
  not_completed: "Closed: not completed (dead end)",
  withdrawn_by_sender: "Closed: withdrawn by sender",
  lost_contact: "Closed: lost contact (no result)",
};

/** FHIR SDOH Clinical Care Task (referral management) statuses. */
export type FhirTaskStatus = "draft" | "requested" | "received" | "accepted" | "rejected" | "in-progress" | "completed" | "failed" | "cancelled";

/** HUD FY2026 HMIS 4.20 Coordinated Entry Event, Referral Result. */
export const HUD_REFERRAL_RESULTS = {
  client_accepted: "Successful referral: client accepted",
  client_rejected: "Unsuccessful referral: client rejected",
  provider_rejected: "Unsuccessful referral: provider rejected",
  no_result: "No result",
} as const;
export type HudReferralResult = keyof typeof HUD_REFERRAL_RESULTS;

export type HandoffMapping = {
  lookup: Exclude<ReferralLookupStatus, "not_found">;
  fhir: FhirTaskStatus;
  hud: HudReferralResult | null;
  ledger: AccessOutcome | null;
  ce: CeClosureCode | null;
};

const DECLINE_BARRIER: Record<DeclineReason, AccessBarrier> = {
  capacity: "waitlist",
  eligibility: "eligibility",
  not_our_service: "other",
  could_not_reach: "no_phone",
  client_declined: "other",
  other: "other",
};

const DEAD_END_BARRIER: Record<DeadEndReason, AccessBarrier> = {
  information: "other",
  capacity: "waitlist",
  eligibility: "eligibility",
  channel: "no_phone",
  document: "documentation",
  transport: "no_transport",
  timing: "hours",
  safety: "safety",
  technical: "other",
  other: "other",
  unresolved: "other",
};

/** The barrier code an outcome writes to the access-outcome ledger. The exact reason stays on the handoff event. */
export function ledgerBarrierFor(state: HandoffState, reason: string | null, barrier: AccessBarrier | null = null): AccessBarrier | null {
  if (barrier) return barrier;
  if (state === "declined") return DECLINE_BARRIER[reason as DeclineReason] ?? "other";
  if (state === "dead_end") return DEAD_END_BARRIER[reason as DeadEndReason] ?? "other";
  if (state === "withdrawn" && reason === "client") return "other";
  return null;
}

/**
 * Maps a handoff state (and, for withdrawn, who withdrew) to every downstream
 * vocabulary. A closed handoff maps as the outcome state it closed from.
 */
export function mapHandoffState(state: Exclude<HandoffState, "closed">, reason: string | null = null): HandoffMapping {
  switch (state) {
    case "draft":
      return { lookup: "received", fhir: "draft", hud: null, ledger: null, ce: null };
    case "sent":
      return { lookup: "received", fhir: "requested", hud: null, ledger: null, ce: "referral_sent" };
    case "received":
      return { lookup: "in_progress", fhir: "received", hud: null, ledger: null, ce: "referral_sent" };
    case "accepted":
      return { lookup: "in_progress", fhir: "accepted", hud: null, ledger: null, ce: "referral_accepted" };
    case "contact_made":
      return { lookup: "in_progress", fhir: "in-progress", hud: null, ledger: null, ce: "referral_accepted" };
    case "declined":
      return { lookup: "outcome_recorded", fhir: "rejected", hud: "provider_rejected", ledger: "not_connected", ce: "declined_by_provider" };
    case "service_started":
      return { lookup: "outcome_recorded", fhir: "completed", hud: "client_accepted", ledger: "connected", ce: "service_begun" };
    case "dead_end":
      return { lookup: "outcome_recorded", fhir: "failed", hud: null, ledger: "not_connected", ce: "not_completed" };
    case "withdrawn":
      return reason === "client"
        ? { lookup: "outcome_recorded", fhir: "cancelled", hud: "client_rejected", ledger: "not_connected", ce: "declined_by_client" }
        // A sender withdrawal re-routes the referral ("Try next"): no outcome is written to the
        // ledger, so the person's code lookup keeps showing the referral as in progress.
        : { lookup: "in_progress", fhir: "cancelled", hud: null, ledger: null, ce: "withdrawn_by_sender" };
    case "lost_contact":
      return { lookup: "outcome_recorded", fhir: "cancelled", hud: "no_result", ledger: "lost_contact", ce: "lost_contact" };
  }
}

/** The mapping for a stored handoff, following a closed one back to the outcome it closed from. */
export function mapStoredHandoff(row: { state: HandoffState; closedFrom?: HandoffState | null; withdrawnBy?: string | null }): HandoffMapping {
  const effective = row.state === "closed" ? (row.closedFrom && row.closedFrom !== "closed" ? row.closedFrom : "lost_contact") : row.state;
  return mapHandoffState(effective as Exclude<HandoffState, "closed">, row.withdrawnBy ?? null);
}

/** Highest CE stage a handoff reached, for the funnel (sent ⊇ accepted ⊇ service begun). */
export function ceStagesReached(timestamps: { sentAt?: number | null; acceptedAt?: number | null; serviceStartedAt?: number | null }) {
  return {
    referralSent: Boolean(timestamps.sentAt),
    referralAccepted: Boolean(timestamps.acceptedAt),
    serviceBegun: Boolean(timestamps.serviceStartedAt),
  };
}

// ── Interim proxy context (addendum M-2) ────────────────────────────────────
/**
 * Context only, never a referral rate. Different population, definitions and
 * denominator from ZipShift handoffs, so it is never placed in a rate field and
 * never compared with one.
 */
export const HHAP_PROXY_CONTEXT = {
  label: "Context only — not a referral rate",
  text: "HHAP reporting for Stanislaus County, Jan 2023 to Jun 2025: 6,456 people connected and 1,181 housed (18.3% housed of those connected). This is a different population, definition and denominator from ZipShift handoffs. It is shown for context and is not a referral rate or a comparison.",
  period: "2023-01 to 2025-06",
  connected: 6456,
  housed: 1181,
  housedShareOfConnectedPct: 18.3,
  source: "Owner gap analysis (ZipShift Research Corpus, Dec 2026), interim HHAP proxy",
} as const;

/** The CoC the comparison export is shaped for. */
export const CA_510 = { cocCode: "CA-510", name: "Turlock, Modesto/Stanislaus County CoC (Stanislaus CSA)" } as const;
