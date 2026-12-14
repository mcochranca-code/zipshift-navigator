import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { INTAKE_FORM_SLUGS, PART2_CONSENT_SLUG, fillableFields, filledCount, intakeManifest, planHandoffDocuments, sanitizeIntakeValues, toFormDate, toInputDate, type HandoffCandidate } from "./index";

const ROOT = path.resolve(__dirname, "../..");
const seedSource = readFileSync(path.join(ROOT, "server/index.ts"), "utf8");
const SEEDS = Array.from(seedSource.matchAll(/\["([a-z0-9-]+)", "[^"]+", "[^"]+", "[^"]+", (?:"[a-z_]+"|null), "([^"]+\.pdf)", "([^"]+)", (\d+)\]/g)).map(([, slug, file, url, pages]) => ({ slug, file, url, pages: Number(pages) }));

describe("intake form manifests", () => {
  it("cover every seeded form, and every seed points at a PDF shipped with the app", () => {
    expect(SEEDS).toHaveLength(10);
    expect(new Set(INTAKE_FORM_SLUGS)).toEqual(new Set(SEEDS.map((seed) => seed.slug)));
    for (const seed of SEEDS) {
      expect(seed.url).toBe(`/forms/intake/${seed.file}`);
      expect(existsSync(path.join(ROOT, "client/public/forms/intake", seed.file)), seed.file).toBe(true);
      const manifest = intakeManifest(seed.slug)!;
      expect(manifest.sourceFileName).toBe(seed.file);
      expect(manifest.pageCount).toBe(seed.pages);
    }
  });

  it("are all real AcroForm field maps with signature slots that name real fields", () => {
    for (const slug of INTAKE_FORM_SLUGS) {
      const manifest = intakeManifest(slug)!;
      expect(manifest.mode, slug).toBe("acroform");
      expect(fillableFields(manifest).length, slug).toBeGreaterThan(5);
      expect(manifest.signatureSlots.length, slug).toBeGreaterThan(0);
      const names = new Set(manifest.fields.map((field) => field.name));
      expect(names.size, `${slug} has duplicate field keys`).toBe(manifest.fields.length);
      for (const slot of manifest.signatureSlots) for (const key of ["signatureField", "dateField", "nameField"] as const) if (slot[key]) expect(names.has(slot[key]!), `${slug} ${slot[key]}`).toBe(true);
      for (const field of manifest.fields) {
        expect(field.label.trim().length, `${slug} ${field.name}`).toBeGreaterThan(0);
        if (field.type === "radio") expect(field.options?.length, `${slug} ${field.name}`).toBeGreaterThan(1);
      }
    }
  });

  it("marks the owner-password-protected CDPH 6247 for a completion record instead of an in-place fill", () => {
    expect(intakeManifest("cdph-6247")!.fillStrategy).toBe("summary");
    for (const slug of INTAKE_FORM_SLUGS.filter((item) => item !== "cdph-6247")) expect(intakeManifest(slug)!.fillStrategy).toBe("acroform");
  });
});

describe("sanitizeIntakeValues", () => {
  const manifest = intakeManifest("caloms-admission")!;
  const text = fillableFields(manifest).find((field) => field.type === "text")!;
  const date = fillableFields(manifest).find((field) => field.type === "date")!;
  const box = fillableFields(manifest).find((field) => field.type === "checkbox")!;
  const radio = fillableFields(manifest).find((field) => field.type === "radio")!;
  const slot = manifest.fields.find((field) => field.signatureSlot)!;

  it("keeps known fields of the right shape and reports the rest by name", () => {
    const { values, rejected } = sanitizeIntakeValues(manifest, { [text.name]: "Jane", [date.name]: "2026-12-13", [box.name]: true, [radio.name]: radio.options![1].value, [slot.name]: "typed into a signature slot", unknown_field: "x", [`${box.name}`.concat("_nope")]: true });
    expect(values).toEqual({ [text.name]: "Jane", [date.name]: "12/13/2026", [box.name]: true, [radio.name]: radio.options![1].value });
    expect(rejected).toEqual(expect.arrayContaining([slot.name, "unknown_field"]));
  });

  it("refuses a radio value that is not one of its options and a non-boolean checkbox", () => {
    const { values, rejected } = sanitizeIntakeValues(manifest, { [radio.name]: "option_99", [box.name]: "yes" });
    expect(values).toEqual({});
    expect(rejected).toEqual([radio.name, box.name]);
  });

  it("trims text to the field's max length", () => {
    const limited = fillableFields(manifest).find((field) => field.maxLength)!;
    const { values } = sanitizeIntakeValues(manifest, { [limited.name]: "x".repeat(limited.maxLength! + 50) });
    expect(String(values[limited.name]).length).toBe(limited.maxLength);
  });

  it("counts filled fields without reading their values", () => {
    expect(filledCount({ a: "x", b: "", c: true, d: false, e: "  " })).toBe(2);
  });

  it("converts dates between the form's MM/DD/YYYY and a date input", () => {
    expect(toFormDate("2026-01-05")).toBe("01/05/2026");
    expect(toInputDate("1/5/2026")).toBe("2026-01-05");
    expect(toInputDate("not a date")).toBe("not a date");
  });
});

describe("planHandoffDocuments (minimum necessary, 42 CFR Part 2)", () => {
  const forms: HandoffCandidate[] = [
    { sessionId: "s-caloms", slug: "caloms-admission", title: "CalOMS", requiredRole: "sud_specialist", clinical: true, completed: true },
    { sessionId: "s-bhrs", slug: "bhrs-materials-acknowledgment", title: "BHRS", requiredRole: "intake_specialist", clinical: false, completed: true },
    { sessionId: "s-tb", slug: "tb-screening-consent", title: "TB", requiredRole: "medical_specialist", clinical: true, completed: true },
    { sessionId: "s-draft", slug: PART2_CONSENT_SLUG, title: "Part 2 consent", requiredRole: "sud_specialist", clinical: true, completed: false },
  ];
  const byId = (plan: ReturnType<typeof planHandoffDocuments>) => Object.fromEntries(plan.map((item) => [item.sessionId, item.withheldReason]));

  it("inside the agency, sends clinical forms only to their own team", () => {
    expect(byId(planHandoffDocuments(forms, { sameAgency: true, toTeam: "sud_specialist", dataSharingAgreement: true }, { part2ConsentSigned: false }))).toEqual({ "s-caloms": null, "s-bhrs": null, "s-tb": "role_restricted", "s-draft": "not_completed" });
  });

  it("to another agency, needs a data-sharing agreement first", () => {
    const plan = planHandoffDocuments(forms, { sameAgency: false, toTeam: "sud_specialist", dataSharingAgreement: false }, { part2ConsentSigned: true });
    expect(plan.every((item) => !item.shared)).toBe(true);
    expect(byId(plan)["s-bhrs"]).toBe("no_data_sharing_agreement");
  });

  it("to another agency, holds back Part 2 records until a signed Part 2 consent is on the case", () => {
    const receiver = { sameAgency: false, toTeam: "sud_specialist", dataSharingAgreement: true };
    expect(byId(planHandoffDocuments(forms, receiver, { part2ConsentSigned: false }))["s-caloms"]).toBe("part2_consent_required");
    const withConsent = planHandoffDocuments(forms, receiver, { part2ConsentSigned: true });
    expect(withConsent.find((item) => item.sessionId === "s-caloms")).toMatchObject({ shared: true, part2: true });
  });

  it("to another agency with no team named, keeps clinical forms back", () => {
    expect(byId(planHandoffDocuments(forms, { sameAgency: false, toTeam: null, dataSharingAgreement: true }, { part2ConsentSigned: true }))).toMatchObject({ "s-caloms": "role_restricted", "s-bhrs": null });
  });
});
