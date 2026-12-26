import { redactPersonalDetails } from "./redact";

/**
 * Pathway-audit task events (The Route to Help, Appendix D3).
 *
 * One row is one rater's coding of one audit attempt: a standardized
 * scenario tried against one directory listing through one channel. Two
 * raters coding the same attempt share an `attemptKey` and differ by
 * `raterId`, so their codes can be compared item by item (percent
 * agreement and Cohen's kappa). Rows are append-only: an adjudication is a
 * new row, never an edit, so original ratings are not erased (§ methods 6).
 *
 * No person is studied here. Attempts are made by auditors against public
 * routes, and the redacted note is stripped of personal details.
 */

export const AUDIT_CHANNELS = ["web", "phone", "text", "email", "walk_in", "chat", "line_211", "other"] as const;
export const AUDIT_EVENT_TYPES = [
  "page_view",
  "search",
  "call_placed",
  "call_answered",
  "voicemail",
  "no_answer",
  "busy_or_disconnected",
  "callback_requested",
  "message_sent",
  "reply_received",
  "form_submitted",
  "requirement_stated",
  "redirect",
  "next_step_given",
  "dead_end",
  "technical_error",
] as const;
export const AUDIT_CONTACT_STATUSES = ["reached_person", "reached_voicemail", "reached_automated", "no_answer", "disconnected", "wrong_number", "web_only", "not_attempted"] as const;
export const AUDIT_REQUIREMENTS = ["none", "photo_id", "proof_of_address", "proof_of_income", "ssn_card", "referral", "appointment", "phone_number", "insurance", "residency", "other", "not_disclosed"] as const;
export const AUDIT_FAILURE_REASONS = ["none", "no_answer", "disconnected", "wrong_info", "closed", "eligibility", "capacity_full", "waitlist", "redirect_loop", "language", "hours", "technical_error", "other"] as const;
export const AUDIT_CAPACITY_STATUSES = ["available", "limited", "full", "waitlist", "not_stated"] as const;
/** Explicit missing-value codes (§ methods 5): never leave a coded item silently blank. */
export const AUDIT_MISSINGNESS_CODES = ["unknown", "not_disclosed", "not_applicable", "unavailable", "not_verified"] as const;

export type AuditChannel = (typeof AUDIT_CHANNELS)[number];
export type AuditEventType = (typeof AUDIT_EVENT_TYPES)[number];
export type AuditContactStatus = (typeof AUDIT_CONTACT_STATUSES)[number];
export type AuditRequirement = (typeof AUDIT_REQUIREMENTS)[number];
export type AuditFailureReason = (typeof AUDIT_FAILURE_REASONS)[number];
export type AuditCapacityStatus = (typeof AUDIT_CAPACITY_STATUSES)[number];
export type AuditMissingnessCode = (typeof AUDIT_MISSINGNESS_CODES)[number];

export type AuditEvent = { seq: number; type: AuditEventType; at: number | null; channel: AuditChannel | null };

export type PathwayAuditInput = {
  attemptKey: string;
  raterId: string;
  scenarioId: string;
  scenarioVersion: string | null;
  listingId: string;
  channel: AuditChannel;
  attemptDate: string;
  startAt: number | null;
  endAt: number | null;
  elapsedSeconds: number | null;
  events: AuditEvent[];
  contactStatus: AuditContactStatus;
  requirementEncountered: AuditRequirement;
  redirectDestination: string | null;
  capacityStatusObserved: AuditCapacityStatus | null;
  actionableContact: boolean;
  deadEnd: boolean;
  failureReason: AuditFailureReason;
  missingnessCode: AuditMissingnessCode | null;
  conditionAssignment: string | null;
  protocolVersion: string | null;
  notesRedacted: string | null;
};

export type PathwayAuditRecord = PathwayAuditInput & { id: string; studyId: string; toolVersion: string | null; createdAt: number };

export const AUDIT_NOTE_MAX = 500;
export const AUDIT_MAX_EVENTS = 50;
const CODE = /^[A-Za-z0-9._-]{1,64}$/;
const SHORT = /^[A-Za-z0-9._ -]{1,32}$/;

const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === "string" && (list as readonly string[]).includes(value);
const optionalString = (value: unknown, pattern: RegExp) => (value === undefined || value === null || value === "" ? null : typeof value === "string" && pattern.test(value.trim()) ? value.trim() : undefined);
const timestamp = (value: unknown) => (value === undefined || value === null || value === "" ? null : typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : undefined);

type Result = { ok: true; value: PathwayAuditInput } | { ok: false; error: string };

/** Validates one rater's coding of one attempt. Free text is limited to a redacted note and a redirect destination. */
export function parsePathwayAuditInput(raw: unknown, isKnownListing: (id: string) => boolean = () => true): Result {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "Send the audit attempt as an object." };
  const body = raw as Record<string, unknown>;
  const attemptKey = typeof body.attemptKey === "string" ? body.attemptKey.trim() : "";
  if (!CODE.test(attemptKey)) return { ok: false, error: "Give the attempt an ID (letters, numbers, dot, dash or underscore). Both raters use the same attempt ID." };
  const raterId = typeof body.raterId === "string" ? body.raterId.trim() : "";
  if (!CODE.test(raterId)) return { ok: false, error: "Give a rater ID, such as R1 or R2." };
  const scenarioId = typeof body.scenarioId === "string" ? body.scenarioId.trim() : "";
  if (!CODE.test(scenarioId)) return { ok: false, error: "Choose the scenario this attempt used." };
  const scenarioVersion = optionalString(body.scenarioVersion, SHORT);
  if (scenarioVersion === undefined) return { ok: false, error: "The scenario version is too long or has unsupported characters." };
  const listingId = typeof body.listingId === "string" ? body.listingId.trim() : "";
  if (!CODE.test(listingId) || !isKnownListing(listingId)) return { ok: false, error: "Choose a directory listing for this attempt." };
  if (!oneOf(AUDIT_CHANNELS, body.channel)) return { ok: false, error: "Choose the channel used." };
  const attemptDate = typeof body.attemptDate === "string" ? body.attemptDate.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(attemptDate) || Number.isNaN(new Date(`${attemptDate}T12:00:00Z`).getTime())) return { ok: false, error: "Give the attempt date as YYYY-MM-DD." };
  const startAt = timestamp(body.startAt);
  const endAt = timestamp(body.endAt);
  if (startAt === undefined || endAt === undefined) return { ok: false, error: "Start and end times must be timestamps." };
  if (startAt !== null && endAt !== null && endAt < startAt) return { ok: false, error: "The end time is before the start time." };
  let elapsedSeconds: number | null = null;
  if (startAt !== null && endAt !== null) elapsedSeconds = Math.round((endAt - startAt) / 1000);
  else if (body.elapsedSeconds !== undefined && body.elapsedSeconds !== null && body.elapsedSeconds !== "") {
    if (typeof body.elapsedSeconds !== "number" || !Number.isFinite(body.elapsedSeconds) || body.elapsedSeconds < 0 || body.elapsedSeconds > 7 * 86_400) return { ok: false, error: "Elapsed time must be a number of seconds." };
    elapsedSeconds = Math.round(body.elapsedSeconds);
  }

  const rawEvents = Array.isArray(body.events) ? body.events : [];
  if (rawEvents.length > AUDIT_MAX_EVENTS) return { ok: false, error: `Record at most ${AUDIT_MAX_EVENTS} events per attempt.` };
  const events: AuditEvent[] = [];
  for (let index = 0; index < rawEvents.length; index += 1) {
    const item = rawEvents[index];
    const event = item as Record<string, unknown> | null;
    if (!event || typeof event !== "object" || !oneOf(AUDIT_EVENT_TYPES, event.type)) return { ok: false, error: `Event ${index + 1} needs a known event type.` };
    const at = timestamp(event.at);
    if (at === undefined) return { ok: false, error: `Event ${index + 1} has an invalid time.` };
    const channel = event.channel === undefined || event.channel === null || event.channel === "" ? null : oneOf(AUDIT_CHANNELS, event.channel) ? event.channel : undefined;
    if (channel === undefined) return { ok: false, error: `Event ${index + 1} has an unknown channel.` };
    const seq = event.seq === undefined ? index + 1 : event.seq;
    if (typeof seq !== "number" || !Number.isInteger(seq) || seq < 1) return { ok: false, error: `Event ${index + 1} needs a sequence number of 1 or more.` };
    events.push({ seq, type: event.type, at, channel });
  }
  // D3: the sequence is unique within an attempt and ordered by time (sequence number when a time is missing).
  if (new Set(events.map((event) => event.seq)).size !== events.length) return { ok: false, error: "Each event needs its own sequence number." };
  events.sort((a, b) => a.seq - b.seq);
  for (let index = 1; index < events.length; index += 1) {
    const before = events[index - 1].at;
    const after = events[index].at;
    if (before !== null && after !== null && after < before) return { ok: false, error: "Events must be in time order." };
  }

  if (!oneOf(AUDIT_CONTACT_STATUSES, body.contactStatus)) return { ok: false, error: "Choose the contact status." };
  if (!oneOf(AUDIT_REQUIREMENTS, body.requirementEncountered)) return { ok: false, error: "Choose the requirement encountered (or none)." };
  const capacity = body.capacityStatusObserved === undefined || body.capacityStatusObserved === null || body.capacityStatusObserved === "" ? null : oneOf(AUDIT_CAPACITY_STATUSES, body.capacityStatusObserved) ? body.capacityStatusObserved : undefined;
  if (capacity === undefined) return { ok: false, error: "Unknown capacity status." };
  if (typeof body.actionableContact !== "boolean") return { ok: false, error: "Say whether the attempt reached an actionable contact (yes or no)." };
  if (typeof body.deadEnd !== "boolean") return { ok: false, error: "Say whether the attempt hit a dead end (yes or no)." };
  if (!oneOf(AUDIT_FAILURE_REASONS, body.failureReason)) return { ok: false, error: "Choose the failure reason (or none)." };
  if (body.actionableContact && body.deadEnd) return { ok: false, error: "An attempt cannot be both an actionable contact and a dead end." };
  const missing = body.missingnessCode === undefined || body.missingnessCode === null || body.missingnessCode === "" ? null : oneOf(AUDIT_MISSINGNESS_CODES, body.missingnessCode) ? body.missingnessCode : undefined;
  if (missing === undefined) return { ok: false, error: "Unknown missingness code." };
  const conditionAssignment = optionalString(body.conditionAssignment, SHORT);
  const protocolVersion = optionalString(body.protocolVersion, SHORT);
  if (conditionAssignment === undefined || protocolVersion === undefined) return { ok: false, error: "Condition and protocol version must be short codes." };
  const redirectDestination = redactPersonalDetails(body.redirectDestination, { maxLength: 160, keepPhoneNumbers: true }) || null;
  const notesRedacted = redactPersonalDetails(body.notesRedacted ?? body.notes, { maxLength: AUDIT_NOTE_MAX, keepPhoneNumbers: false }) || null;

  return {
    ok: true,
    value: {
      attemptKey, raterId, scenarioId, scenarioVersion, listingId, channel: body.channel, attemptDate, startAt, endAt, elapsedSeconds, events,
      contactStatus: body.contactStatus, requirementEncountered: body.requirementEncountered, redirectDestination, capacityStatusObserved: capacity,
      actionableContact: body.actionableContact, deadEnd: body.deadEnd, failureReason: body.failureReason, missingnessCode: missing,
      conditionAssignment, protocolVersion, notesRedacted,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Export                                                              */
/* ------------------------------------------------------------------ */

export const PATHWAY_AUDIT_CSV_COLUMNS = [
  "attempt_id", "rater_id", "scenario_id", "scenario_version", "service_id", "channel", "attempt_date", "start_timestamp", "end_timestamp", "elapsed_seconds",
  "event_sequence", "contact_attempt_status", "requirement_encountered", "redirect_destination", "capacity_status_observed", "actionable_contact", "dead_end",
  "failure_reason", "missingness_code", "condition_assignment", "tool_version", "protocol_version", "notes_redacted", "recorded_at",
] as const;

const iso = (value: number | null) => (value === null ? "" : new Date(value).toISOString());

/** Spreadsheet-safe CSV cell: quoted, and a leading =, +, - or @ is neutralised so it cannot run as a formula. */
export function csvCell(value: unknown) {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

/** D3 column names; the event sequence is `seq:type@ISO-time` joined by ` > ` (time blank when not recorded). */
export function pathwayAuditsToCsv(records: readonly PathwayAuditRecord[]) {
  const rows = records.map((record) => [
    record.attemptKey, record.raterId, record.scenarioId, record.scenarioVersion, record.listingId, record.channel, record.attemptDate, iso(record.startAt), iso(record.endAt), record.elapsedSeconds,
    record.events.map((event) => `${event.seq}:${event.type}${event.channel ? `/${event.channel}` : ""}@${iso(event.at)}`).join(" > "),
    record.contactStatus, record.requirementEncountered, record.redirectDestination, record.capacityStatusObserved, record.actionableContact ? "yes" : "no", record.deadEnd ? "yes" : "no",
    record.failureReason, record.missingnessCode, record.conditionAssignment, record.toolVersion, record.protocolVersion, record.notesRedacted, iso(record.createdAt),
  ]);
  return [PATHWAY_AUDIT_CSV_COLUMNS as readonly unknown[], ...rows].map((row) => row.map(csvCell).join(",")).join("\n");
}

/* ------------------------------------------------------------------ */
/* Inter-rater agreement                                               */
/* ------------------------------------------------------------------ */

export const AGREEMENT_ITEMS = ["contactStatus", "requirementEncountered", "actionableContact", "deadEnd", "failureReason", "capacityStatusObserved", "channel"] as const;
export type AgreementItem = (typeof AGREEMENT_ITEMS)[number];

export type ItemAgreement = { item: AgreementItem; pairs: number; agreements: number; percentAgreement: number | null; kappa: number | null };
export type AgreementSummary = { doubleCodedAttempts: number; items: ItemAgreement[]; note: string };

/**
 * Cohen's kappa for two raters over paired categorical codes. Returns null when there are no
 * pairs, or when chance agreement is 1 (both raters used one identical category throughout).
 */
export function cohensKappa(pairs: ReadonlyArray<readonly [string, string]>): number | null {
  if (!pairs.length) return null;
  const n = pairs.length;
  const observed = pairs.filter(([a, b]) => a === b).length / n;
  const first = new Map<string, number>();
  const second = new Map<string, number>();
  for (const [a, b] of pairs) { first.set(a, (first.get(a) ?? 0) + 1); second.set(b, (second.get(b) ?? 0) + 1); }
  let expected = 0;
  first.forEach((count, category) => { expected += (count / n) * ((second.get(category) ?? 0) / n); });
  if (expected >= 1) return null;
  return (observed - expected) / (1 - expected);
}

const round = (value: number | null, places = 3) => (value === null ? null : Math.round(value * 10 ** places) / 10 ** places);

/**
 * Per-item agreement across double-coded attempts. For each attempt the two earliest distinct
 * raters (by rater ID order) are compared; a third rater's or an adjudicator's later row is kept in
 * the data but not counted here, so adjudication never inflates agreement.
 */
export function interRaterAgreement(records: ReadonlyArray<Pick<PathwayAuditRecord, "attemptKey" | "raterId" | "createdAt" | AgreementItem>>): AgreementSummary {
  const byAttempt = new Map<string, Map<string, (typeof records)[number]>>();
  for (const record of [...records].sort((a, b) => a.createdAt - b.createdAt)) {
    const raters = byAttempt.get(record.attemptKey) ?? new Map();
    if (!raters.has(record.raterId)) raters.set(record.raterId, record); // first coding by each rater
    byAttempt.set(record.attemptKey, raters);
  }
  const paired = Array.from(byAttempt.values()).filter((raters) => raters.size >= 2).map((raters) => {
    const [a, b] = Array.from(raters.keys()).sort();
    return [raters.get(a)!, raters.get(b)!] as const;
  });
  const items = AGREEMENT_ITEMS.map((item): ItemAgreement => {
    const pairs = paired.map(([a, b]) => [String(a[item] ?? "missing"), String(b[item] ?? "missing")] as const);
    const agreements = pairs.filter(([x, y]) => x === y).length;
    return { item, pairs: pairs.length, agreements, percentAgreement: pairs.length ? round((agreements / pairs.length) * 100, 1) : null, kappa: round(cohensKappa(pairs)) };
  });
  return {
    doubleCodedAttempts: paired.length,
    items,
    note: "Agreement compares the first coding by the two lowest rater IDs on each attempt. Kappa is blank when no pairs exist or both raters used a single identical code. Small samples give unstable kappa; report with uncertainty. Agreement does not establish construct validity.",
  };
}
