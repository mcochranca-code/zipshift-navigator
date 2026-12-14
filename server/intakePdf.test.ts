import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { INTAKE_FORM_SLUGS, fillableFields, intakeManifest, type IntakeFieldValues } from "../shared/intakeForms";
import { testSignaturePng } from "./intakePdfTestSupport";
import { fillIntakePdf, formatSignedDate, readBlankForm, sha256Hex, winAnsiSafe, type IntakeSigner } from "./intakePdf";

const signers: IntakeSigner[] = [
  { role: "client", name: "Client Tester", signedAt: Date.UTC(2026, 11, 13, 20), png: testSignaturePng(), signatureSha256: "a".repeat(64), acknowledgement: "I reviewed this form." },
  { role: "staff", name: "Staff Tester", signedAt: Date.UTC(2026, 11, 13, 21), png: testSignaturePng(), signatureSha256: "b".repeat(64), acknowledgement: "Staff reviewed this form." },
];

function sampleValues(slug: string): IntakeFieldValues {
  const values: IntakeFieldValues = {};
  for (const field of fillableFields(intakeManifest(slug)!)) values[field.name] = field.type === "checkbox" ? true : field.type === "radio" ? field.options![0].value : field.type === "date" ? "12/13/2026" : `Sample ñ “quoted” 漢 ${field.type}`;
  return values;
}

describe("fillIntakePdf", () => {
  it.each(INTAKE_FORM_SLUGS)("fills, signs and flattens %s into a valid PDF with a certificate page", async (slug) => {
    const manifest = intakeManifest(slug)!;
    const blank = readBlankForm(manifest.sourceFileName);
    expect(blank, "blank form is shipped in client/public/forms/intake").not.toBeNull();
    const result = await fillIntakePdf({ manifest, title: slug, blank: blank!, values: sampleValues(slug), signers, caseReference: "ZS-TEST-0001", generatedAt: Date.UTC(2026, 11, 13, 22) });
    expect(result.sha256).toBe(sha256Hex(result.bytes));
    expect(result.skippedFields).toEqual([]);
    expect(result.filledFields).toBe(fillableFields(manifest).length);
    expect(result.stampedSlots).toBeGreaterThan(0);
    const reopened = await PDFDocument.load(result.bytes, { throwOnInvalidObject: true });
    expect(reopened.getForm().getFields()).toHaveLength(0);
    if (manifest.fillStrategy === "acroform") expect(reopened.getPageCount()).toBe(manifest.pageCount + 1);
    else expect(reopened.getPageCount()).toBeGreaterThanOrEqual(2);
  }, 30_000);

  it("stamps the signer's date in the form's date format", () => {
    expect(formatSignedDate(Date.UTC(2026, 11, 14, 5), "America/Los_Angeles")).toBe("12/13/2026");
  });

  it("replaces characters the standard font cannot encode", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    expect(winAnsiSafe("José “Pepe” — 漢 □", font)).toBe('José "Pepe" - ? [ ]');
  });
});
