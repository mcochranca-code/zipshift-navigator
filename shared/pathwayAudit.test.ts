import { describe, expect, it } from "vitest";
import { cohensKappa, csvCell, interRaterAgreement, parsePathwayAuditInput, pathwayAuditsToCsv, type PathwayAuditRecord } from "./pathwayAudit";

const base = {
  attemptKey: "A-1", raterId: "R1", scenarioId: "S1", listingId: "ZS-D-0001", channel: "phone", attemptDate: "2026-12-20",
  contactStatus: "reached_person", requirementEncountered: "photo_id", actionableContact: true, deadEnd: false, failureReason: "none",
};

describe("parsePathwayAuditInput", () => {
  it("accepts a minimal attempt and computes elapsed seconds from start and end", () => {
    const parsed = parsePathwayAuditInput({ ...base, startAt: 1_000_000, endAt: 1_090_000 });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.value.elapsedSeconds).toBe(90);
  });

  it("orders events by sequence, rejects duplicate sequence numbers and out-of-order times", () => {
    const ordered = parsePathwayAuditInput({ ...base, events: [{ seq: 2, type: "call_answered", at: 2000 }, { seq: 1, type: "call_placed", at: 1000 }] });
    expect(ordered.ok && ordered.value.events.map((event) => event.type)).toEqual(["call_placed", "call_answered"]);
    expect(parsePathwayAuditInput({ ...base, events: [{ seq: 1, type: "call_placed" }, { seq: 1, type: "voicemail" }] }).ok).toBe(false);
    expect(parsePathwayAuditInput({ ...base, events: [{ seq: 1, type: "call_placed", at: 5000 }, { seq: 2, type: "voicemail", at: 1000 }] }).ok).toBe(false);
    expect(parsePathwayAuditInput({ ...base, events: [{ seq: 1, type: "telepathy" }] }).ok).toBe(false);
  });

  it("requires yes/no codes, known vocabularies and a known listing", () => {
    expect(parsePathwayAuditInput({ ...base, actionableContact: "yes" }).ok).toBe(false);
    expect(parsePathwayAuditInput({ ...base, channel: "pigeon" }).ok).toBe(false);
    expect(parsePathwayAuditInput({ ...base, attemptDate: "2026-13-40" }).ok).toBe(false);
    expect(parsePathwayAuditInput({ ...base }, () => false).ok).toBe(false);
    expect(parsePathwayAuditInput({ ...base, startAt: 2000, endAt: 1000 }).ok).toBe(false);
  });

  it("redacts personal details from the note", () => {
    const parsed = parsePathwayAuditInput({ ...base, notesRedacted: "client Jane at jane@example.com 209-555-0101" });
    expect(parsed.ok && parsed.value.notesRedacted).toBe("client Jane at [removed] [removed]");
  });
});

describe("cohensKappa", () => {
  it("is 1 for perfect agreement, 0 at chance, null without pairs or variation", () => {
    expect(cohensKappa([["a", "a"], ["b", "b"]])).toBe(1);
    expect(cohensKappa([["a", "a"], ["a", "b"], ["b", "a"], ["b", "b"]])).toBe(0);
    expect(cohensKappa([])).toBeNull();
    expect(cohensKappa([["a", "a"], ["a", "a"]])).toBeNull();
  });

  it("matches a textbook example", () => {
    // 50 items: both yes 20, A yes/B no 5, A no/B yes 10, both no 15 → po 0.7, pe 0.5, kappa 0.4.
    const pairs: Array<[string, string]> = [
      ...Array(20).fill(["y", "y"]), ...Array(5).fill(["y", "n"]), ...Array(10).fill(["n", "y"]), ...Array(15).fill(["n", "n"]),
    ];
    expect(cohensKappa(pairs)).toBeCloseTo(0.4, 10);
  });
});

const record = (overrides: Partial<PathwayAuditRecord>): PathwayAuditRecord => ({
  id: "x", studyId: "s", attemptKey: "A-1", raterId: "R1", scenarioId: "S1", scenarioVersion: null, listingId: "L", channel: "phone", attemptDate: "2026-12-20",
  startAt: null, endAt: null, elapsedSeconds: null, events: [], contactStatus: "reached_person", requirementEncountered: "none", redirectDestination: null,
  capacityStatusObserved: null, actionableContact: true, deadEnd: false, failureReason: "none", missingnessCode: null, conditionAssignment: null, toolVersion: null,
  protocolVersion: null, notesRedacted: null, createdAt: 1, ...overrides,
});

describe("interRaterAgreement", () => {
  it("compares the first coding of the two lowest rater IDs per attempt and ignores later adjudications", () => {
    const summary = interRaterAgreement([
      record({ raterId: "R1", createdAt: 1, failureReason: "none" }),
      record({ raterId: "R2", createdAt: 2, failureReason: "no_answer" }),
      record({ raterId: "R2", createdAt: 3, failureReason: "none" }), // R2 re-codes later: not counted
      record({ attemptKey: "A-2", raterId: "R1", createdAt: 4 }),
      record({ attemptKey: "A-3", raterId: "R1", createdAt: 5 }), // single-coded
      record({ attemptKey: "A-2", raterId: "R2", createdAt: 6 }),
    ]);
    expect(summary.doubleCodedAttempts).toBe(2);
    const failure = summary.items.find((item) => item.item === "failureReason")!;
    expect(failure).toMatchObject({ pairs: 2, agreements: 1, percentAgreement: 50 });
    expect(summary.items.find((item) => item.item === "contactStatus")).toMatchObject({ percentAgreement: 100, kappa: null });
  });
});

describe("CSV export", () => {
  it("uses D3 column names and neutralises formula-like cells", () => {
    const csv = pathwayAuditsToCsv([record({ notesRedacted: "=HYPERLINK(1)", events: [{ seq: 1, type: "call_placed", at: Date.UTC(2026, 11, 20, 17), channel: "phone" }] })]);
    const [header, row] = csv.split("\n");
    expect(header.startsWith('"attempt_id","rater_id","scenario_id","scenario_version","service_id"')).toBe(true);
    expect(row).toContain("\"'=HYPERLINK(1)\"");
    expect(row).toContain("1:call_placed/phone@2026-12-20T17:00:00.000Z");
    expect(csvCell('a"b')).toBe('"a""b"');
  });
});
