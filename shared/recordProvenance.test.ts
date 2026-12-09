import { describe, expect, it } from "vitest";
import providers from "../client/src/data/providers.json";
import { RETIRED_FIELD_PATTERN } from "./retiredFields";
import {
  DOCUMENT_STATES,
  DOCUMENT_STATE_LABELS,
  FAILURE_COPY,
  ID_FEE_HELP,
  STALE_AFTER_DAYS,
  alternateRoutes,
  documentRequirements,
  nextStepSummary,
  orNotStated,
  provenance,
  referralInfo,
  similarServices,
} from "./recordProvenance";

const now = new Date(2026, 11, 8); // 2026-12-08

describe("provenance and staleness (brief (c)2)", () => {
  it("labels seed records as sample data, never verified, and flags their age", () => {
    for (const record of providers as Array<Record<string, unknown>>) {
      const prov = provenance(record as never, now);
      expect(prov.sample).toBe(true);
      expect(prov.sourceLabel).toBe("sample data");
      expect(prov.verified).toBe(false);
      expect(prov.lastVerified).toBeNull();
      expect(prov.stale).toBe(true);
      expect(record).toHaveProperty("source_url");
      expect(record).toHaveProperty("last_verified");
      expect(String(record.verification_status).toLowerCase()).not.toBe("verified");
    }
  });

  it("marks a checked record stale only after the threshold", () => {
    const fresh = provenance({ source: "Provider website", source_url: "https://example.org", last_verified: "2026-11-01", verification_status: "verified" }, now);
    expect(fresh).toMatchObject({ sample: false, stale: false, verified: true, lastVerified: "2026-11-01", sourceUrl: "https://example.org/" });

    const edge = new Date(2026, 8, 9); // exactly 90 days before now
    const atThreshold = provenance({ last_verified: `${edge.getFullYear()}-${String(edge.getMonth() + 1).padStart(2, "0")}-${String(edge.getDate()).padStart(2, "0")}` }, now);
    expect(atThreshold.ageDays).toBe(STALE_AFTER_DAYS);
    expect(atThreshold.stale).toBe(false);

    const old = provenance({ last_verified: "2026-05-05", verification_status: "verified" }, now);
    expect(old.stale).toBe(true);
    expect(old.verified).toBe(false);
  });

  it("treats a record with no date as possibly out of date, and rejects unsafe links", () => {
    const noDate = provenance({ source: "Flyer" }, now);
    expect(noDate.ageDays).toBeNull();
    expect(noDate.stale).toBe(true);
    expect(provenance({ source_url: "javascript:alert(1)" }, now).sourceUrl).toBeNull();
  });

  it("says 'Not publicly stated' instead of a blank", () => {
    expect(orNotStated("", "en")).toBe("Not publicly stated");
    expect(orNotStated("Unknown", "en")).toBe("Not publicly stated");
    expect(orNotStated(null, "es")).toBe("No lo dicen públicamente");
    expect(orNotStated("English", "en")).toBe("English");
  });
});

describe("document states (brief (c)3)", () => {
  it("codes every one of the five states", () => {
    expect(documentRequirements({ documents_required: ["ID", "Proof of income"] }).map((d) => d.state)).toEqual(["required", "required"]);
    expect(documentRequirements({ documents_required: ["ID if available"] })[0]).toMatchObject({ document: "ID", state: "alternative_accepted" });
    expect(documentRequirements({ documents_required: ["ID"], document_alternatives: ["Self-attestation accepted"] })[0].state).toBe("alternative_accepted");
    expect(documentRequirements({ documents_required: ["None required"] })[0].state).toBe("not_required");
    expect(documentRequirements({ documents_required: [] })[0].state).toBe("not_stated");
    expect(documentRequirements({})[0].state).toBe("not_stated");
    expect(documentRequirements({ documents_required: ["ID/status docs may vary by assessment/referral"] })[0].state).toBe("unknown");
  });

  it("prefers explicit structured requirements and ignores invalid states", () => {
    const explicit = documentRequirements({ document_requirements: [{ document: "Birth certificate", state: "not_required" }, { document: "Junk", state: "maybe" }], documents_required: ["ID"] });
    expect(explicit).toEqual([{ document: "Birth certificate", state: "not_required", alternative: null }]);
  });

  it("has a label in English and Spanish for every state", () => {
    for (const state of DOCUMENT_STATES) {
      expect(DOCUMENT_STATE_LABELS.en[state]).toBeTruthy();
      expect(DOCUMENT_STATE_LABELS.es[state]).toBeTruthy();
    }
    expect(ID_FEE_HELP.en.body).toMatch(/no fee/);
    expect(ID_FEE_HELP.es.body).toMatch(/sin costo/);
  });

  it("does not report every bundled listing as requiring documents", () => {
    const states = new Set((providers as never[]).flatMap((record) => documentRequirements(record).map((d) => d.state)));
    expect(states.has("not_required")).toBe(true);
    expect(states.has("alternative_accepted")).toBe(true);
  });
});

describe("referral rules (brief (c)11)", () => {
  it("surfaces referral state with a self-referral route", () => {
    expect(referralInfo({ referral_required: "Yes" })).toMatchObject({ state: "required" });
    expect(referralInfo({ referral_required: "Yes" }).selfReferral).toMatch(/refer yourself/);
    expect(referralInfo({ referral_required: "No" }).state).toBe("not_required");
    expect(referralInfo({ referral_required: "Unknown" }).state).toBe("not_stated");
    expect(referralInfo({ referral_required: "Yes", self_referral_route: "Call the intake line and ask for a self-referral." }).selfReferral).toBe("Call the intake line and ask for a self-referral.");
    expect(referralInfo({ documents_required: ["ID alternatives; CE assessment"] }).prerequisites).toEqual(["CE assessment"]);
  });
});

describe("Try Next (brief (c)6)", () => {
  type Item = { record_id: string; org_name: string; cat: string; legacy_rank?: number };
  const items: Item[] = [
    { record_id: "a", org_name: "Zeta Pantry", cat: "food", legacy_rank: 9 },
    { record_id: "b", org_name: "Alpha Pantry", cat: "food", legacy_rank: 1 },
    { record_id: "c", org_name: "Middle Pantry", cat: "food", legacy_rank: 5 },
    { record_id: "d", org_name: "Shelter", cat: "shelter" },
  ];

  it("lists similar services by name, not by any score", () => {
    expect(similarServices(items[3], items, (item) => item.cat)).toEqual([]);
    expect(similarServices(items[0], items, (item) => item.cat).map((item) => item.org_name)).toEqual(["Alpha Pantry", "Middle Pantry"]);
  });

  it("always offers 211 as an alternate route, plus every channel the listing has", () => {
    const routes = alternateRoutes({ record_id: "x", org_name: "X", phone: "(209) 555-0100", website: "example.org", address: "1 Main St", walk_in_allowed: "Yes" });
    expect(routes.map((route) => route.kind)).toEqual(["call", "website", "walk_in", "call_211"]);
    expect(routes[0].href).toBe("tel:2095550100");
    expect(alternateRoutes({ record_id: "y", org_name: "Y" }).map((route) => route.kind)).toEqual(["call_211"]);
  });

  it("has separate copy for wrong number, closed, and turned away", () => {
    expect(Object.keys(FAILURE_COPY.en)).toEqual(["wrong_number", "closed", "turned_away"]);
    expect(Object.keys(FAILURE_COPY.es)).toEqual(["wrong_number", "closed", "turned_away"]);
    expect(FAILURE_COPY.en.wrong_number.message).toMatch(/not with you/);
  });
});

describe("next-step summary (brief (c)12)", () => {
  it("includes service, contact, requirements and next step, and nothing about the person", () => {
    const record = (providers as never[])[0] as { org_name: string; phone: string };
    const text = nextStepSummary(record as never, { language: "en", nextStep: "Call first.", now });
    expect(text).toContain(record.org_name);
    expect(text).toContain(record.phone);
    expect(text).toMatch(/Papers: /);
    expect(text).toMatch(/Next step: Call first\./);
    expect(text).toMatch(/Sample data/);
    expect(text).toMatch(/may be out of date/);
    expect(text).toMatch(/does not guarantee service/);
    expect(text).not.toMatch(RETIRED_FIELD_PATTERN);
    const es = nextStepSummary(record as never, { language: "es", nextStep: "Llame primero.", now });
    expect(es).toMatch(/Siguiente paso: Llame primero\./);
  });
});
