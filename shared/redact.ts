/**
 * Strips personal details from short free-text notes that the public or
 * auditors type (listing problem reports, pathway-audit notes). The aim is
 * "no personal info collected": the note is cut to a fixed length, control
 * characters are removed, and email addresses, Social Security numbers,
 * long card-like digit runs and dates of birth are replaced before the text
 * is stored. Phone numbers are removed too unless the caller keeps them
 * (a "wrong phone" report needs the listing's correct number).
 */

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const SSN = /\b\d{3}[- ]\d{2}[- ]\d{4}\b/g;
const LONG_DIGITS = /\b\d(?:[ -]?\d){11,18}\b/g;
const DATE_OF_BIRTH = /\b(?:0?[1-9]|1[0-2])[/-](?:0?[1-9]|[12]\d|3[01])[/-](?:19|20)\d{2}\b/g;
const PHONE = /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;

export const REDACTED = "[removed]";

export function redactPersonalDetails(raw: unknown, options: { maxLength: number; keepPhoneNumbers?: boolean }): string {
  if (typeof raw !== "string") return "";
  // eslint-disable-next-line no-control-regex
  let text = raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return "";
  text = text.replace(EMAIL, REDACTED).replace(SSN, REDACTED).replace(LONG_DIGITS, REDACTED).replace(DATE_OF_BIRTH, REDACTED);
  if (!options.keepPhoneNumbers) text = text.replace(PHONE, REDACTED);
  return text.slice(0, options.maxLength).trim();
}
