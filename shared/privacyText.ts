/**
 * No free-text identifiers (Privacy 2; MtR Ethics 1).
 *
 * Anonymous notes must not carry a way to identify someone. This flags the
 * patterns that most often slip in: phone numbers, email addresses, Social
 * Security numbers, birth dates, and long ID or case numbers. It is a guard,
 * not a guarantee; the client warns before sending and the API refuses.
 */

const PATTERNS: Array<{ kind: IdentifierKind; pattern: RegExp }> = [
  { kind: "email", pattern: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i },
  { kind: "ssn", pattern: /\b\d{3}[-\s.]\d{2}[-\s.]\d{4}\b/ },
  // (209) 555-0100, 209-555-0100, 209.555.0100, +1 209 555 0100, 2095550100
  { kind: "phone", pattern: /(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\b\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/ },
  // 1/2/1990, 01-02-90, 1990-01-02
  { kind: "date_of_birth", pattern: /\b(?:\d{1,2}[/-]\d{1,2}[/-](?:19|20)?\d{2}|(?:19|20)\d{2}-\d{1,2}-\d{1,2})\b/ },
  { kind: "date_of_birth", pattern: /\b(?:dob|d\.o\.b\.|born on|birthday|fecha de nacimiento|nac[ií] el)\b/i },
  // Driver's license / ID / Medi-Cal / case numbers: a letter run plus 7+ digits, or 8+ digits in a row.
  { kind: "id_number", pattern: /\b[A-Z]{1,2}\d{7,}\b/i },
  { kind: "id_number", pattern: /\b\d{8,}\b/ },
];

export type IdentifierKind = "email" | "ssn" | "phone" | "date_of_birth" | "id_number";

/** Kinds of identifier found in the text (empty when none). */
export function findLikelyIdentifiers(text: string): IdentifierKind[] {
  if (!text) return [];
  const found = new Set<IdentifierKind>();
  for (const { kind, pattern } of PATTERNS) if (pattern.test(text)) found.add(kind);
  return Array.from(found);
}

export function containsLikelyIdentifier(text: string): boolean {
  return findLikelyIdentifiers(text).length > 0;
}
