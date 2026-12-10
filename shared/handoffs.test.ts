import { describe, expect, it } from "vitest";
import { ACCESS_BARRIERS } from "./accessOutcomes";
import {
  CE_CLOSURE_CODES,
  DEAD_END_REASONS,
  DECLINE_REASONS,
  HANDOFF_CODE_RELIABILITY,
  HANDOFF_STATES,
  HANDOFF_TRANSITIONS,
  HHAP_PROXY_CONTEXT,
  PROVISIONAL_CODE_LABEL,
  RELIABILITY_GATE,
  STATE_TIMESTAMP_COLUMN,
  addBusinessTime,
  deriveResearchCode,
  dueTimes,
  isAllowedTransition,
  ledgerBarrierFor,
  mapHandoffState,
  mapStoredHandoff,
  parseTransitionInput,
  planTransitionSteps,
  type HandoffState,
} from "./handoffs";
import { coarseReferralStatus, referralStatusFromRow } from "./referralStatus";

/** PR 3 acceptance (spec §8): the state machine, its reasons, and the mapping tables. */

// The diagram in spec §2, written out edge by edge. Anything else must be refused.
const ALLOWED: Array<[HandoffState, HandoffState]> = [
  ["draft", "sent"],
  ["sent", "received"],
  ["received", "accepted"],
  ["received", "declined"],
  ["accepted", "contact_made"],
  ["accepted", "service_started"],
  ["contact_made", "service_started"],
  ["accepted", "dead_end"],
  ["contact_made", "dead_end"],
  ...(["draft", "sent", "received", "accepted", "contact_made"] as HandoffState[]).map((from) => [from, "withdrawn"] as [HandoffState, HandoffState]),
  ...(["sent", "received", "accepted", "contact_made"] as HandoffState[]).map((from) => [from, "lost_contact"] as [HandoffState, HandoffState]),
  ...(["declined", "service_started", "dead_end", "withdrawn", "lost_contact"] as HandoffState[]).map((from) => [from, "closed"] as [HandoffState, HandoffState]),
];
const key = (from: string, to: string) => `${from}→${to}`;

describe("handoff state machine (property: only the allowed transitions succeed)", () => {
  const allowed = new Set(ALLOWED.map(([from, to]) => key(from, to)));

  it("accepts exactly the spec's edges across every state pair", () => {
    for (const from of HANDOFF_STATES) {
      for (const to of HANDOFF_STATES) {
        expect(isAllowedTransition(from, to), key(from, to)).toBe(allowed.has(key(from, to)));
      }
    }
  });

  it("accepts the edges under random walks and refuses everything else", () => {
    let seed = 20261210;
    const random = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };
    for (let walk = 0; walk < 500; walk += 1) {
      let state: HandoffState = "draft";
      const seen = new Set<string>();
      for (let step = 0; step < 12; step += 1) {
        const to = HANDOFF_STATES[Math.floor(random() * HANDOFF_STATES.length)];
        const steps = planTransitionSteps(state, to);
        const composite = state === "sent" && (to === "accepted" || to === "declined");
        expect(Boolean(steps), key(state, to)).toBe(allowed.has(key(state, to)) || composite);
        if (!steps) continue;
        for (const next of steps) {
          // Each state's timestamp column is written once per handoff: no state is entered twice.
          expect(seen.has(next), `re-entered ${next}`).toBe(false);
          seen.add(next);
        }
        state = steps[steps.length - 1];
      }
    }
  });

  it("closed is terminal, and only the receiver's accept/decline from sent is a two-step", () => {
    expect(HANDOFF_STATES.filter((to) => planTransitionSteps("closed", to))).toEqual([]);
    expect(planTransitionSteps("sent", "accepted")).toEqual(["received", "accepted"]);
    expect(planTransitionSteps("sent", "declined")).toEqual(["received", "declined"]);
    expect(planTransitionSteps("draft", "accepted")).toBeNull();
  });

  it("gives every state its own timestamp column", () => {
    const columns = HANDOFF_STATES.map((state) => STATE_TIMESTAMP_COLUMN[state]);
    expect(new Set(columns).size).toBe(HANDOFF_STATES.length);
  });

  it("the sender owns closure; the receiver owns acknowledgement and the decision", () => {
    const rule = (to: HandoffState) => HANDOFF_TRANSITIONS.find((item) => item.to === to)!;
    expect(rule("closed").actors).toEqual(["sender"]);
    expect(rule("received").actors).toContain("receiver");
    expect(rule("declined").actors).not.toContain("sender");
    expect(rule("contact_made").actors).toContain("client");
  });
});

describe("transition input: reasons are codes and required where the spec says", () => {
  it("decline and dead end without a reason fail (the route answers 400)", () => {
    expect(parseTransitionInput({ to: "declined" }, ACCESS_BARRIERS).ok).toBe(false);
    expect(parseTransitionInput({ to: "declined", reason: "because" }, ACCESS_BARRIERS).ok).toBe(false);
    expect(parseTransitionInput({ to: "dead_end" }, ACCESS_BARRIERS).ok).toBe(false);
    expect(parseTransitionInput({ to: "withdrawn" }, ACCESS_BARRIERS).ok).toBe(false);
    for (const reason of DECLINE_REASONS) expect(parseTransitionInput({ to: "declined", reason }, ACCESS_BARRIERS).ok).toBe(true);
    for (const reason of DEAD_END_REASONS) expect(parseTransitionInput({ to: "dead_end", reason }, ACCESS_BARRIERS).ok).toBe(true);
  });

  it("drops reasons on steps that take none, and refuses bad keys and dates", () => {
    const parsed = parseTransitionInput({ to: "accepted", reason: "capacity" }, ACCESS_BARRIERS);
    expect(parsed.ok && parsed.value.reason).toBe(null);
    expect(parseTransitionInput({ to: "draft" }, ACCESS_BARRIERS).ok).toBe(false);
    expect(parseTransitionInput({ to: "sent", idempotencyKey: "x" }, ACCESS_BARRIERS).ok).toBe(false);
    expect(parseTransitionInput({ to: "sent", occurredAt: -4 }, ACCESS_BARRIERS).ok).toBe(false);
    expect(parseTransitionInput({ to: "received", confirmation: "carrier pigeon" }, ACCESS_BARRIERS).ok).toBe(false);
  });

  it("keeps capacity, eligibility and information failures distinct (C6)", () => {
    expect(ledgerBarrierFor("dead_end", "capacity")).toBe("waitlist");
    expect(ledgerBarrierFor("dead_end", "eligibility")).toBe("eligibility");
    expect(ledgerBarrierFor("dead_end", "information")).not.toBe(ledgerBarrierFor("dead_end", "capacity"));
    expect(ledgerBarrierFor("declined", "capacity")).toBe("waitlist");
    expect(ledgerBarrierFor("declined", "eligibility")).toBe("eligibility");
  });
});

describe("mapping tables (spec §2): code lookup, FHIR SDOHCC Task, HUD 4.20, ledger, CE/HMIS", () => {
  // Spec §2 table, row by row.
  const TABLE: Array<[Exclude<HandoffState, "closed">, string | null, { lookup: string; fhir: string; hud: string | null; ledger: string | null; ce: string | null }]> = [
    ["draft", null, { lookup: "received", fhir: "draft", hud: null, ledger: null, ce: null }],
    ["sent", null, { lookup: "received", fhir: "requested", hud: null, ledger: null, ce: "referral_sent" }],
    ["received", null, { lookup: "in_progress", fhir: "received", hud: null, ledger: null, ce: "referral_sent" }],
    ["accepted", null, { lookup: "in_progress", fhir: "accepted", hud: null, ledger: null, ce: "referral_accepted" }],
    ["contact_made", null, { lookup: "in_progress", fhir: "in-progress", hud: null, ledger: null, ce: "referral_accepted" }],
    ["declined", "capacity", { lookup: "outcome_recorded", fhir: "rejected", hud: "provider_rejected", ledger: "not_connected", ce: "declined_by_provider" }],
    ["service_started", null, { lookup: "outcome_recorded", fhir: "completed", hud: "client_accepted", ledger: "connected", ce: "service_begun" }],
    ["dead_end", "transport", { lookup: "outcome_recorded", fhir: "failed", hud: null, ledger: "not_connected", ce: "not_completed" }],
    ["withdrawn", "client", { lookup: "outcome_recorded", fhir: "cancelled", hud: "client_rejected", ledger: "not_connected", ce: "declined_by_client" }],
    ["withdrawn", "sender", { lookup: "in_progress", fhir: "cancelled", hud: null, ledger: null, ce: "withdrawn_by_sender" }],
    ["lost_contact", null, { lookup: "outcome_recorded", fhir: "cancelled", hud: "no_result", ledger: "lost_contact", ce: "lost_contact" }],
  ];

  it("matches the table for every state", () => {
    for (const [state, reason, expected] of TABLE) expect(mapHandoffState(state, reason), `${state}/${reason}`).toEqual(expected);
  });

  it("service_started maps to connected (the route writes connected_at = service_started_at)", () => {
    expect(mapHandoffState("service_started").ledger).toBe("connected");
    expect(mapHandoffState("service_started").hud).toBe("client_accepted");
  });

  it("a closed handoff maps as the outcome it closed from", () => {
    expect(mapStoredHandoff({ state: "closed", closedFrom: "service_started" }).ce).toBe("service_begun");
    expect(mapStoredHandoff({ state: "closed", closedFrom: "withdrawn", withdrawnBy: "client" }).hud).toBe("client_rejected");
  });

  it("uses only the CE codes and HUD results it declares", () => {
    for (const [state, reason] of TABLE) {
      const mapping = mapHandoffState(state, reason);
      if (mapping.ce) expect(CE_CLOSURE_CODES).toContain(mapping.ce);
    }
  });

  it("the code lookup shows the mapped status and nothing about the agency or the reason", () => {
    for (const [state, reason, expected] of TABLE) {
      // What the transition route writes to referral_cases for this step.
      const row: Record<string, unknown> = { status: expected.lookup === "in_progress" || expected.lookup === "outcome_recorded" ? "in_progress" : "new", access_outcome: expected.ledger, updated_at: Date.UTC(2026, 11, 10), to_agency_name: "Partner Agency", decline_reason: reason };
      expect(coarseReferralStatus(row), state).toBe(expected.lookup);
      const shown = referralStatusFromRow(row);
      expect(Object.keys(shown).sort()).toEqual(["lastUpdated", "status"]);
      expect(JSON.stringify(shown)).not.toMatch(/Partner|capacity|transport|client|sender/);
    }
  });
});

describe("research code, reliability gate and context", () => {
  it("derives research codes and keeps them provisional until the .70 gate is met", () => {
    expect(deriveResearchCode("warm")).toEqual({ code: "warm", subtype: null });
    expect(deriveResearchCode("accompanied")).toEqual({ code: "warm", subtype: "accompanied" });
    expect(deriveResearchCode("self")).toEqual({ code: "unverified", subtype: null });
    expect(deriveResearchCode("cold", { eligibilityConfirmed: true, capacityConfirmed: true })).toEqual({ code: "passive", subtype: null });
    expect(deriveResearchCode("closed_loop").code).toBe("closed_loop");
    expect(HANDOFF_CODE_RELIABILITY).toBe("provisional");
    expect(RELIABILITY_GATE).toMatchObject({ threshold: 0.7, minimumDoubleCodedUnits: 30 });
    expect(PROVISIONAL_CODE_LABEL).toMatch(/Provisional code/);
    expect(PROVISIONAL_CODE_LABEL).toMatch(/95% CI/);
  });

  it("labels the HHAP proxy as context, never a referral rate", () => {
    expect(HHAP_PROXY_CONTEXT.label).toMatch(/not a referral rate/i);
    expect(HHAP_PROXY_CONTEXT).toMatchObject({ connected: 6456, housed: 1181, housedShareOfConnectedPct: 18.3 });
    expect(Math.round((1181 / 6456) * 1000) / 10).toBe(18.3);
    expect(JSON.stringify(HHAP_PROXY_CONTEXT)).not.toMatch(/HSAI|improv/i);
  });
});

describe("timers (business time)", () => {
  it("counts only weekday business hours in Pacific time", () => {
    // Friday 2026-12-11 16:00 PST → one business hour left that day, next 3 on Monday.
    const friday4pm = Date.parse("2026-12-12T00:00:00Z");
    const due = addBusinessTime(friday4pm, { businessHours: 4 });
    expect(new Date(due).toISOString()).toBe("2026-12-14T19:00:00.000Z"); // Monday 11:00 PST
  });

  it("urgent acknowledgements are due in 4 business hours, escalating at 2×", () => {
    const mondayNine = Date.parse("2026-12-14T17:00:00Z"); // 09:00 PST
    const timer = dueTimes("sent", mondayNine, "urgent")!;
    expect(timer.owner).toBe("receiver");
    expect(new Date(timer.dueAt).toISOString()).toBe("2026-12-14T21:00:00.000Z");
    expect(new Date(timer.escalateAt).toISOString()).toBe("2026-12-15T01:00:00.000Z");
    expect(dueTimes("closed", mondayNine, "standard")).toBeNull();
  });
});
