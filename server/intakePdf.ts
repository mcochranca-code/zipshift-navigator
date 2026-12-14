import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PDFCheckBox, PDFDocument, PDFName, PDFRef, PDFDropdown, PDFRadioGroup, PDFSignature, PDFTextField, StandardFonts, rgb, type PDFField, type PDFFont, type PDFPage, type PDFImage } from "pdf-lib";
import { PART2_FORM_SLUGS, PART2_REDISCLOSURE_NOTICE, fillableFields, type IntakeFieldValues, type IntakeFormManifest, type SignerRole } from "../shared/intakeForms/core";

/**
 * Fills an official intake PDF from saved values and the recorded signatures,
 * flattens it, and appends a signature certificate page.
 *
 * PHI: values and signer names are written into the PDF only. Nothing here
 * logs them, and errors name fields, never their values.
 */

export type IntakeSigner = { role: SignerRole; name: string; signedAt: number; png: Uint8Array | null; signatureSha256: string | null; acknowledgement: string };
export type FillInput = {
  manifest: IntakeFormManifest;
  title: string;
  blank: Uint8Array;
  values: IntakeFieldValues;
  signers: IntakeSigner[];
  caseReference: string;
  generatedAt: number;
  timeZone?: string;
};
export type FillResult = { bytes: Uint8Array; sha256: string; filledFields: number; skippedFields: string[]; stampedSlots: number };

const here = path.dirname(fileURLToPath(import.meta.url));

/** Where the blank forms live: client/public in dev and on Vercel (includeFiles), dist/public after a build. */
export function blankFormDirectories() {
  return [
    path.resolve(process.cwd(), "client/public/forms/intake"),
    path.resolve(process.cwd(), "dist/public/forms/intake"),
    path.resolve(here, "../client/public/forms/intake"),
    path.resolve(here, "public/forms/intake"),
    path.resolve(here, "../public/forms/intake"),
    path.resolve(here, "../../client/public/forms/intake"),
  ];
}

/** Reads a blank form from disk; null when it is not bundled (the caller may fetch it from the site instead). */
export function readBlankForm(fileName: string): Uint8Array | null {
  if (!/^[A-Za-z0-9._-]+\.pdf$/.test(fileName)) return null;
  for (const directory of blankFormDirectories()) {
    const candidate = path.join(directory, fileName);
    if (existsSync(candidate)) return new Uint8Array(readFileSync(candidate));
  }
  return null;
}

export function sha256Hex(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function formatSignedDate(timestamp: number, timeZone = "America/Los_Angeles") {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(timestamp));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("month")}/${get("day")}/${get("year")}`;
}

function formatSignedDateTime(timestamp: number, timeZone = "America/Los_Angeles") {
  return new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(new Date(timestamp));
}

/** Standard fonts encode WinAnsi only: map common punctuation and replace anything else with "?". */
export function winAnsiSafe(text: string, font: PDFFont) {
  const supported = new Set(font.getCharacterSet());
  const mapped = text.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/\u2026/g, "...").replace(/[\u25A1\u2610]/g, "[ ]").replace(/\t/g, " ");
  let out = "";
  for (const char of mapped) {
    const code = char.codePointAt(0)!;
    out += char === "\n" || supported.has(code) ? char : "?";
  }
  return out;
}

function wrap(text: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      if (!word) continue;
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= width) { line = candidate; continue; }
      if (line) lines.push(line);
      let rest = word;
      while (font.widthOfTextAtSize(rest, size) > width && rest.length > 1) {
        let cut = rest.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > width) cut -= 1;
        lines.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    lines.push(line);
  }
  return lines;
}

type Writer = { page: PDFPage; y: number };
function newPage(doc: PDFDocument): Writer {
  const page = doc.addPage([612, 792]);
  return { page, y: 742 };
}
function writeLines(doc: PDFDocument, writer: Writer, text: string, font: PDFFont, size: number, options: { indent?: number; gap?: number; color?: [number, number, number] } = {}) {
  const indent = options.indent ?? 0;
  for (const line of wrap(winAnsiSafe(text, font), font, size, 512 - indent)) {
    if (writer.y < 60) Object.assign(writer, newPage(doc));
    writer.page.drawText(line, { x: 50 + indent, y: writer.y, size, font, color: rgb(...(options.color ?? [0.1, 0.1, 0.12])) });
    writer.y -= size + 4;
  }
  writer.y -= options.gap ?? 2;
}

function widgetPlacements(doc: PDFDocument, field: PDFField) {
  const pages = doc.getPages();
  const placements: Array<{ page: PDFPage; x: number; y: number; width: number; height: number }> = [];
  for (const widget of field.acroField.getWidgets()) {
    const rect = widget.getRectangle();
    const widgetRef = doc.context.getObjectRef(widget.dict);
    const pageRef = widget.P();
    let page = pages.find((candidate) => pageRef && candidate.ref === pageRef);
    if (!page && widgetRef) page = pages.find((candidate) => candidate.node.Annots()?.asArray().some((ref) => ref === widgetRef));
    if (page) placements.push({ page, ...rect });
  }
  return placements;
}

/** Some source forms' pages keep references to widgets flattening deleted; drop them so the xref stays valid. */
function dropDanglingAnnotations(doc: PDFDocument) {
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (let index = annots.size() - 1; index >= 0; index -= 1) {
      const entry = annots.get(index);
      if (entry instanceof PDFRef && !doc.context.lookup(entry)) annots.remove(index);
    }
    if (annots.size() === 0) page.node.delete(PDFName.of("Annots"));
  }
}

function setText(field: PDFField, value: string, font: PDFFont) {
  if (!(field instanceof PDFTextField)) return false;
  let text = winAnsiSafe(value, font);
  if (!field.isMultiline()) text = text.replace(/\s*\n\s*/g, "; ");
  const max = field.getMaxLength();
  if (max !== undefined && text.length > max) text = text.slice(0, max);
  field.setText(text);
  return true;
}

async function appendCertificate(doc: PDFDocument, input: FillInput, details: { filledFields: number; sourceSha256: string; images: Map<IntakeSigner, PDFImage | null> }) {
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const writer = newPage(doc);
  writeLines(doc, writer, "Signature certificate", bold, 16, { gap: 6 });
  writeLines(doc, writer, input.title, bold, 11);
  writeLines(doc, writer, `Official source: ${input.manifest.sourceFileName} (SHA-256 ${details.sourceSha256})`, font, 8);
  writeLines(doc, writer, `Case reference: ${input.caseReference}`, font, 9);
  writeLines(doc, writer, `Completed in ZipShift: ${formatSignedDateTime(input.generatedAt, input.timeZone)} · ${details.filledFields} form fields filled`, font, 9, { gap: 10 });
  for (const signer of input.signers) {
    writeLines(doc, writer, `${signer.role === "client" ? "Client / participant" : "Staff / care team"}: ${signer.name}`, bold, 10);
    writeLines(doc, writer, `Signed ${formatSignedDateTime(signer.signedAt, input.timeZone)}${signer.signatureSha256 ? ` · signature image SHA-256 ${signer.signatureSha256}` : ""}`, font, 8);
    writeLines(doc, writer, `Acknowledgement: ${signer.acknowledgement}`, font, 8, { indent: 8 });
    const image = details.images.get(signer);
    if (image) {
      if (writer.y < 120) Object.assign(writer, newPage(doc));
      const scale = Math.min(220 / image.width, 60 / image.height);
      writer.page.drawImage(image, { x: 58, y: writer.y - image.height * scale, width: image.width * scale, height: image.height * scale });
      writer.y -= image.height * scale + 6;
      writer.page.drawLine({ start: { x: 58, y: writer.y }, end: { x: 300, y: writer.y }, thickness: 0.5, color: rgb(0.5, 0.5, 0.5) });
      writer.y -= 14;
    }
  }
  writeLines(doc, writer, "Signatures were drawn on screen in the ZipShift care portal, each with a typed acknowledgement, and are hashed and kept in the case audit history. This is an in-portal electronic signature record, not a certificate from a regulated e-signature provider.", font, 8, { gap: 6, color: [0.35, 0.35, 0.4] });
  if (PART2_FORM_SLUGS.has(input.manifest.slug)) writeLines(doc, writer, PART2_REDISCLOSURE_NOTICE, bold, 8);
}

/**
 * Builds the completed PDF. acroform: fills, stamps signer names/dates and
 * drawn signatures into the form's signature fields, flattens. summary (an
 * owner-password-protected source pdf-lib cannot write): a completion record
 * listing every filled field. Both end with the signature certificate.
 */
export async function fillIntakePdf(input: FillInput): Promise<FillResult> {
  const { manifest } = input;
  const sourceSha256 = sha256Hex(input.blank);
  const skippedFields: string[] = [];
  let filledFields = 0;
  let stampedSlots = 0;
  let doc: PDFDocument;
  if (manifest.fillStrategy === "acroform") {
    doc = await PDFDocument.load(input.blank, { updateMetadata: false });
    const form = doc.getForm();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const allFields = form.getFields();
    const byName = new Map<string, PDFField>();
    for (const field of allFields) if (!byName.has(field.getName())) byName.set(field.getName(), field);
    const fieldFor = (definition: { name: string; pdfName?: string; type: string }) => {
      const candidates = allFields.filter((field) => field.getName() === (definition.pdfName ?? definition.name));
      const wanted = (field: PDFField) => definition.type === "checkbox" ? field instanceof PDFCheckBox : definition.type === "radio" ? field instanceof PDFRadioGroup : definition.type === "dropdown" ? field instanceof PDFDropdown : definition.type === "signature" ? field instanceof PDFSignature : field instanceof PDFTextField;
      return candidates.find(wanted) ?? candidates[0];
    };
    for (const definition of fillableFields(manifest)) {
      const value = input.values[definition.name];
      if (value === undefined || value === "" || value === false) continue;
      const field = fieldFor(definition);
      if (!field) { skippedFields.push(definition.name); continue; }
      try {
        if (field instanceof PDFCheckBox) { if (value === true) field.check(); }
        else if (field instanceof PDFRadioGroup) { if (typeof value === "string" && field.getOptions().includes(value)) field.select(value); else { skippedFields.push(definition.name); continue; } }
        else if (field instanceof PDFDropdown) { if (typeof value === "string") field.select(value); }
        else if (typeof value === "string") { if (!setText(field, value, font)) { skippedFields.push(definition.name); continue; } }
        filledFields += 1;
      } catch {
        skippedFields.push(definition.name);
      }
    }
    const images = new Map<IntakeSigner, PDFImage | null>();
    for (const signer of input.signers) images.set(signer, signer.png ? await doc.embedPng(signer.png) : null);
    for (const slot of manifest.signatureSlots) {
      const signer = input.signers.find((candidate) => candidate.role === slot.role);
      if (!signer) continue;
      const date = formatSignedDate(signer.signedAt, input.timeZone);
      if (slot.dateField) { const field = byName.get(slot.dateField); if (field) setText(field, date, font); }
      if (slot.nameField) { const field = byName.get(slot.nameField); if (field) setText(field, signer.name, font); }
      if (slot.signatureField) {
        const field = byName.get(slot.signatureField);
        if (!field) continue;
        const image = images.get(signer);
        if (field instanceof PDFTextField) {
          // Typed name stays legible under the drawn signature; the image is drawn after flattening.
          setText(field, image ? "" : signer.name, font);
        }
        stampedSlots += 1;
      }
    }
    form.updateFieldAppearances(font);
    // Note where each signature goes, flatten (field appearances paint an opaque box), then draw on top.
    const stamps: Array<{ place: ReturnType<typeof widgetPlacements>[number]; image: PDFImage | null; name: string }> = [];
    for (const slot of manifest.signatureSlots) {
      const signer = input.signers.find((candidate) => candidate.role === slot.role);
      const field = slot.signatureField ? byName.get(slot.signatureField) : undefined;
      if (!signer || !field) continue;
      const image = images.get(signer) ?? null;
      if (!image && field instanceof PDFTextField) continue; // typed name already in the field
      for (const place of widgetPlacements(doc, field)) stamps.push({ place, image, name: signer.name });
    }
    for (const field of form.getFields()) if (field instanceof PDFSignature) form.removeField(field);
    form.flatten({ updateFieldAppearances: false });
    dropDanglingAnnotations(doc);
    for (const { place, image, name } of stamps) {
      if (image) {
        const scale = Math.min((place.width - 4) / image.width, Math.max(place.height - 6, 14) / image.height);
        place.page.drawImage(image, { x: place.x + 2, y: place.y + 6, width: image.width * scale, height: image.height * scale });
      }
      place.page.drawText(winAnsiSafe(name, font), { x: place.x + 2, y: place.y + 1, size: image ? 6 : 10, font, color: rgb(0.2, 0.2, 0.25) });
    }
    await appendCertificate(doc, input, { filledFields, sourceSha256, images });
    // Re-home the flattened pages in a fresh document: it renumbers every object (some sources carry
    // generation-1 objects that pdf-lib's writer leaves out of the xref) and drops leftover form plumbing.
    const clean = await PDFDocument.create();
    for (const page of await clean.copyPages(doc, doc.getPageIndices())) clean.addPage(page);
    doc = clean;
  } else {
    doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const writer = newPage(doc);
    writeLines(doc, writer, `Completion record: ${input.title}`, bold, 15, { gap: 6 });
    writeLines(doc, writer, `The official ${manifest.sourceFileName} is owner-password protected, so ZipShift does not write into it. This record carries the completed fields and signatures; keep it with the official form.`, font, 9, { gap: 10, color: [0.35, 0.35, 0.4] });
    let lastPage = 0;
    for (const definition of fillableFields(manifest)) {
      const value = input.values[definition.name];
      if (value === undefined || value === "" || value === false) continue;
      if (definition.page !== lastPage) { writeLines(doc, writer, `Page ${definition.page}`, bold, 10, { gap: 2 }); lastPage = definition.page; }
      const shown = value === true ? "Yes" : definition.options?.find((option) => option.value === value)?.label ?? String(value);
      writeLines(doc, writer, `${definition.label}: ${shown}`, font, 9, { indent: 8 });
      filledFields += 1;
    }
    const images = new Map<IntakeSigner, PDFImage | null>();
    for (const signer of input.signers) images.set(signer, signer.png ? await doc.embedPng(signer.png) : null);
    stampedSlots = input.signers.length;
    await appendCertificate(doc, input, { filledFields, sourceSha256, images });
  }
  doc.setTitle(`${input.title} (completed)`);
  doc.setProducer("ZipShift intake");
  doc.setCreationDate(new Date(input.generatedAt));
  doc.setModificationDate(new Date(input.generatedAt));
  const bytes = await doc.save({ useObjectStreams: false });
  return { bytes, sha256: sha256Hex(bytes), filledFields, skippedFields, stampedSlots };
}
