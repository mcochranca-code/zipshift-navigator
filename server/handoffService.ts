import { CONTACT_PREFERENCE_LABELS, isContactPreference } from "../shared/accessOutcomes";
import {
  CLOSURE_PROMPT_DAYS,
  DAY_MS,
  HANDOFF_CODE_RELIABILITY,
  HANDOFF_STATE_LABELS,
  HANDOFF_TRANSITIONS,
  HANDOFF_TYPE_LABELS,
  OPEN_HANDOFF_STATES,
  OUTCOME_HANDOFF_STATES,
  PROVISIONAL_CODE_LABEL,
  dueTimes,
  isHandoffState,
  isHandoffType,
  mapStoredHandoff,
  type HandoffState,
  type HandoffType,
  type TransitionActor,
  type WorkItemKind,
} from "../shared/handoffs";
import { capabilityScope, can } from "../shared/permissions";
import { isSensitiveLocation } from "../shared/sensitiveLocations";
import { provenance, similarServices } from "../shared/recordProvenance";
import type { StaffContext } from "./caseScope";

/**
 * Server-side handoff rules (staff workflow spec §2, PR 3) that do not need the
 * database: who may act, which actions to offer, the work items each state
 * opens, and the non-PHI packet. The routes in server/index.ts load rows and
 * call these.
 */

export const NEXT_STEPS = ["call_provider", "walk_in", "wait_for_call", "attend_appointment", "bring_documents", "check_back_with_code", "other"] as const;
export type NextStep = (typeof NEXT_STEPS)[number];
export const NEXT_STEP_LABELS: Record<NextStep, string> = {
  call_provider: "Call the provider",
  walk_in: "Go in during walk-in hours",
  wait_for_call: "Wait for the provider to call",
  attend_appointment: "Attend the appointment",
  bring_documents: "Bring the listed documents",
  check_back_with_code: "Check back with the referral code",
  other: "Other next step (see the listing)",
};
export function isNextStep(value: unknown): value is NextStep {
  return typeof value === "string" && (NEXT_STEPS as readonly string[]).includes(value);
}

export const ACK_LINK_TTL_MS = 7 * DAY_MS;
export const ACK_LINK_ACTIONS = ["acknowledge", "accept", "decline"] as const;
export type AckLinkAction = (typeof ACK_LINK_ACTIONS)[number];
export const ACK_ACTION_TARGET: Record<AckLinkAction, HandoffState> = { acknowledge: "received", accept: "accepted", decline: "declined" };

export type HandoffRow = Record<string, any> & {
  id: string;
  case_id: string;
  state: string;
  from_agency_id: string;
  to_agency_id: string | null;
  to_team: string | null;
  created_by: string;
};

export type AgencyInfo = { id: string; name: string; agencyType: string; dsaStatus: string; ackMode: string } | null;

/** An agency is on the platform when it exists and acknowledges in the app (not by signed link). */
export function receivingOnPlatform(agency: AgencyInfo) {
  return Boolean(agency) && agency!.ackMode === "on_platform";
}

/** Onboarded partner with a signed data-sharing agreement: the only case where name and phone can join the packet. */
export function onboardedWithAgreement(agency: AgencyInfo) {
  return Boolean(agency) && agency!.agencyType === "partner" && agency!.ackMode === "on_platform" && agency!.dsaStatus === "signed";
}

/**
 * Receiving side: the staff member's agency is the handoff's receiving agency
 * and their role answers handoffs (partner intake, navigators and supervisors
 * for their agency; clinical specialists only for their own team). Unlike the
 * older team handoffs, a handoff with no receiving agency has no on-platform
 * receiver at all.
 */
export function isReceiver(staff: StaffContext | null, row: Pick<HandoffRow, "to_agency_id" | "to_team" | "state">) {
  if (!staff || !row.to_agency_id || row.state === "draft") return false;
  const scope = capabilityScope(staff.role, "handoff.respond");
  if (!scope || staff.agencyId !== row.to_agency_id) return false;
  if (scope === "own_team") return Boolean(staff.team) && row.to_team === staff.team;
  return true;
}

/** Sending side: the sender's agency, and either the person who sent it or someone whose handoff.create scope reaches the case. */
export function isSender(staff: StaffContext | null, row: Pick<HandoffRow, "from_agency_id" | "created_by">, caseInSenderScope: boolean) {
  if (!staff || !can(staff.role, "handoff.create")) return false;
  if (staff.agencyId !== row.from_agency_id) return false;
  return row.created_by === staff.userId || caseInSenderScope;
}

/** The actor kinds this staff member holds on this handoff. */
export function actorKinds(staff: StaffContext | null, row: HandoffRow, context: { caseInSenderScope: boolean }): Set<TransitionActor> {
  const kinds = new Set<TransitionActor>();
  if (isReceiver(staff, row)) kinds.add("receiver");
  if (isSender(staff, row, context.caseInSenderScope)) {
    kinds.add("sender");
    kinds.add("sender_confirmed");
  }
  return kinds;
}

/**
 * The sender may record receipt and the accept/decline decision only for an
 * agency that is off the platform (spec §2 timers table). Contact, service
 * started and dead end may be recorded by the sender on confirmation for any agency.
 */
const RECEIVER_DECISIONS: readonly HandoffState[] = ["received", "accepted", "declined"];
export function senderMayConfirm(to: HandoffState, receivingOffPlatform: boolean) {
  return !RECEIVER_DECISIONS.includes(to) || receivingOffPlatform;
}

/** Actions to offer this viewer: each allowed next state and the actor it would be taken as. */
export function availableActions(state: HandoffState, kinds: Set<TransitionActor>, receivingOffPlatform: boolean): Array<{ to: HandoffState; as: TransitionActor; needsConfirmation: boolean }> {
  const actions: Array<{ to: HandoffState; as: TransitionActor; needsConfirmation: boolean }> = [];
  for (const rule of HANDOFF_TRANSITIONS) {
    if (!rule.from.includes(state)) continue;
    const actor = (["receiver", "sender", "sender_confirmed"] as TransitionActor[]).find((kind) => kinds.has(kind) && rule.actors.includes(kind) && (kind !== "sender_confirmed" || senderMayConfirm(rule.to, receivingOffPlatform)));
    if (actor) actions.push({ to: rule.to, as: actor, needsConfirmation: actor === "sender_confirmed" });
  }
  // A receiver may accept or decline straight from "sent": recorded as received, then the decision.
  if (state === "sent" && kinds.has("receiver")) {
    for (const to of ["accepted", "declined"] as HandoffState[]) if (!actions.some((action) => action.to === to)) actions.push({ to, as: "receiver", needsConfirmation: false });
  }
  return actions;
}

/**
 * Picks the actor a requested step is taken as. The receiver wins when the
 * person holds both sides; the sender may record an off-platform step only with
 * a confirmation method.
 */
export function chooseActor(to: HandoffState, from: HandoffState, kinds: Set<TransitionActor>, confirmation: string | null, receivingOffPlatform: boolean): TransitionActor | null {
  const rule = HANDOFF_TRANSITIONS.find((candidate) => candidate.to === to && candidate.from.includes(from));
  const composite = from === "sent" && (to === "accepted" || to === "declined");
  const allowed = rule ? rule.actors : composite ? (["receiver", "sender_confirmed"] as TransitionActor[]) : [];
  if (kinds.has("receiver") && allowed.includes("receiver")) return "receiver";
  if (kinds.has("sender") && allowed.includes("sender")) return "sender";
  if (kinds.has("sender_confirmed") && allowed.includes("sender_confirmed") && confirmation && senderMayConfirm(to, receivingOffPlatform)) return "sender_confirmed";
  return null;
}

export type PlannedWorkItem = { kind: WorkItemKind; ownerUserId: string | null; ownerAgencyId: string | null; ownerRole: string | null; ownerTeam: string | null; dueAt: number | null; escalateAt: number | null; payload: Record<string, string | number | null> };

/**
 * Work items a state opens. Every earlier open item for the handoff is closed
 * first, except the 30-day closure prompt, which stays until the loop is closed.
 */
export function workItemsForState(row: HandoffRow & { priority?: string | null }, state: HandoffState, startedAt: number, context: { receivingAgency: AgencyInfo }): PlannedWorkItem[] {
  const items: PlannedWorkItem[] = [];
  const sender = { ownerUserId: row.created_by, ownerAgencyId: row.from_agency_id, ownerRole: null, ownerTeam: null };
  const timer = dueTimes(state, startedAt, row.priority);
  if (timer) {
    // An off-platform agency cannot see the app, so the sender owns its acknowledgement and decision.
    const receiverOwned = timer.owner === "receiver" && receivingOnPlatform(context.receivingAgency) && Boolean(row.to_agency_id);
    const owner = receiverOwned ? { ownerUserId: null, ownerAgencyId: row.to_agency_id, ownerRole: null, ownerTeam: row.to_team || null } : sender;
    items.push({ kind: timer.kind, ...owner, dueAt: timer.dueAt, escalateAt: timer.escalateAt, payload: { state } });
  }
  if (state === "sent") items.push({ kind: "closure_prompt", ...sender, dueAt: startedAt + CLOSURE_PROMPT_DAYS * DAY_MS, escalateAt: startedAt + CLOSURE_PROMPT_DAYS * 2 * DAY_MS, payload: { suggestion: "lost_contact" } });
  if (OUTCOME_HANDOFF_STATES.includes(state)) items.push({ kind: "close_loop", ...sender, dueAt: startedAt, escalateAt: null, payload: { state, tryNext: state === "declined" || state === "dead_end" ? 1 : 0 } });
  if (state === "dead_end") items.push({ kind: "directory_report", ownerUserId: null, ownerAgencyId: null, ownerRole: "steward", ownerTeam: null, dueAt: null, escalateAt: null, payload: { providerId: row.provider_id ?? null, reason: row.dead_end_reason ?? null } });
  return items;
}

/** Which open work items a transition into `state` completes. */
export function completesWorkItem(kind: string, state: HandoffState) {
  if (kind === "directory_report") return false;
  if (kind === "closure_prompt") return state === "closed";
  if (kind === "close_loop") return state === "closed";
  return true;
}

export type ProviderRecord = Record<string, unknown> & { record_id: string; org_name: string; service_category?: string };

/** Client-safe view of a handoff for staff. No free text exists on a handoff, so there is none to leak. */
export function presentHandoff(row: HandoffRow, extras: { actions?: ReturnType<typeof availableActions>; toAgencyName?: string | null; fromAgencyName?: string | null; caseNumber?: string | null; providerName?: string | null } = {}) {
  const state = isHandoffState(row.state) ? row.state : "draft";
  const type = isHandoffType(row.handoff_type) ? (row.handoff_type as HandoffType) : "cold";
  const mapping = mapStoredHandoff({ state, closedFrom: isHandoffState(row.closed_from) ? row.closed_from : null, withdrawnBy: row.withdrawn_by ?? null });
  const ts = (value: unknown) => (value === null || value === undefined ? null : Number(value));
  return {
    id: row.id,
    caseId: row.case_id,
    caseNumber: extras.caseNumber ?? null,
    sequenceNo: Number(row.sequence_no ?? 1),
    previousHandoffId: row.previous_handoff_id ?? null,
    type,
    typeLabel: HANDOFF_TYPE_LABELS[type].label,
    state,
    stateLabel: HANDOFF_STATE_LABELS[state],
    priority: row.priority ?? "standard",
    serviceCategory: row.service_category ?? null,
    providerId: row.provider_id ?? null,
    providerName: extras.providerName ?? null,
    fromAgencyId: row.from_agency_id,
    fromAgencyName: extras.fromAgencyName ?? null,
    toAgencyId: row.to_agency_id,
    toAgencyName: extras.toAgencyName ?? null,
    toTeam: row.to_team ?? null,
    loopTracking: Boolean(row.loop_tracking),
    nextStep: row.next_step ?? null,
    reasons: { decline: row.decline_reason ?? null, deadEnd: row.dead_end_reason ?? null, withdrawnBy: row.withdrawn_by ?? null, close: row.close_reason ?? null },
    timestamps: {
      createdAt: ts(row.created_at), sentAt: ts(row.sent_at), receivedAt: ts(row.received_at), acceptedAt: ts(row.accepted_at), declinedAt: ts(row.declined_at),
      contactMadeAt: ts(row.contact_made_at), serviceStartedAt: ts(row.service_started_at), deadEndAt: ts(row.dead_end_at), withdrawnAt: ts(row.withdrawn_at),
      lostContactAt: ts(row.lost_contact_at), closedAt: ts(row.closed_at),
    },
    // Research and outcome coding: provisional until the reliability gate is met.
    coding: {
      researchCode: row.research_code ?? null,
      researchSubtype: row.research_subtype ?? null,
      ceClosureCode: mapping.ce,
      hudReferralResult: mapping.hud,
      fhirTaskStatus: mapping.fhir,
      reliabilityStatus: HANDOFF_CODE_RELIABILITY,
      note: PROVISIONAL_CODE_LABEL,
    },
    open: OPEN_HANDOFF_STATES.includes(state),
    actions: extras.actions ?? [],
    version: Number(row.version ?? 0),
  };
}

/**
 * The auto-filled packet (R11): public listing facts, the next step, the
 * contact preference and the referral code. Name and phone are added only for
 * an onboarded partner with a signed data-sharing agreement and the person's
 * recorded consent. A sensitive-location listing never gets an address.
 */
export function buildHandoffPacket(input: {
  row: HandoffRow;
  caseNumber: string;
  contactPreference: unknown;
  intake: Record<string, unknown>;
  provider: ProviderRecord | null;
  receivingAgency: AgencyInfo;
  sendingAgencyName: string | null;
  now?: Date;
}) {
  const { row, provider } = input;
  const record = provider ?? null;
  const prov = record ? provenance(record as never, input.now) : null;
  const sensitive = record ? isSensitiveLocation(record) : false;
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
  const list = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())) : []);
  const includeIdentifiers = Boolean(row.share_identifiers_consent) && onboardedWithAgreement(input.receivingAgency);
  return {
    referralCode: input.caseNumber,
    sendingAgency: input.sendingAgencyName,
    service: {
      category: row.service_category ?? text(record?.service_category) ?? null,
      organization: text(record?.org_name),
      program: text(record?.program_name),
    },
    verifiedContact: record ? {
      phone: text(record.phone),
      website: text(record.website),
      address: sensitive ? null : text(record.address),
      hours: text(record.hours),
      lastVerified: prov?.lastVerified ?? null,
      verified: Boolean(prov?.verified),
      status: prov?.verified ? "verified" : "may be out of date",
    } : null,
    requirements: list(record?.documents_required),
    acceptedAlternatives: list(record?.document_alternatives),
    nextStep: isNextStep(row.next_step) ? NEXT_STEP_LABELS[row.next_step] : null,
    contactPreference: isContactPreference(input.contactPreference) ? CONTACT_PREFERENCE_LABELS[input.contactPreference].en : null,
    identifiers: includeIdentifiers ? { name: text(input.intake.name), phone: text(input.intake.phone) } : null,
    identifiersIncluded: includeIdentifiers,
    identifiersRule: "Name and phone are included only for an onboarded partner with a signed data-sharing agreement and the person's consent.",
  };
}

/** "Try next": same need category, not the listing that failed, alphabetical (never ranked). Sensitive listings are left out. */
export function tryNextAlternates(providers: ProviderRecord[], current: { providerId: string | null; serviceCategory: string | null }, limit = 5, now = new Date()) {
  const categoryOf = (item: ProviderRecord) => String(item.service_category || "");
  const safe = providers.filter((item) => !isSensitiveLocation(item));
  const anchor = safe.find((item) => item.record_id === current.providerId) ?? ({ record_id: current.providerId ?? "__none__", org_name: "", service_category: current.serviceCategory ?? "" } as ProviderRecord);
  return similarServices(anchor, safe, categoryOf, limit).map((item) => {
    const prov = provenance(item as never, now);
    return { providerId: item.record_id, organization: item.org_name, program: (item.program_name as string) || null, serviceCategory: categoryOf(item), phone: (item.phone as string) || null, lastVerified: prov.lastVerified, status: prov.verified ? "verified" : "may be out of date" };
  });
}
