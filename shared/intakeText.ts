import { findLikelyIdentifiers } from "./privacyText";

/**
 * Guards for the free text on the public intake (brief (e)5; MtR Ethics 1).
 *
 * - "Tell us a little more" is capped at 500 characters and refused when it
 *   carries a phone number, email, SSN, birth date or ID number.
 * - The name is optional. There is no placeholder name: an intake with no name
 *   is stored with no name (null), never as "ZipShift client".
 * - A phone number is accepted only in the phone field, as a 10-digit US number.
 *
 * Shared so the client can warn before sending; the API enforces the same rules.
 */

export const INTAKE_SITUATION_MAX = 500;
export const INTAKE_NAME_MAX = 80;

export type IntakeTextInput = { name?: unknown; phone?: unknown; situation?: unknown };
export type IntakeText = { name: string | null; phone: string | null; situation: string | null };
export type IntakeTextError = { field: "name" | "phone" | "situation"; code: "too_long" | "identifier" | "invalid" | "type" };

const clean = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

/** Normalizes a US phone number to 10 digits, or null when it is not one. */
export function normalizeUsPhone(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 10) return digits;
  if (digits.length === 11 && digits.startsWith("1")) return digits.slice(1);
  return null;
}

export function validateIntakeText(input: IntakeTextInput): { ok: true; value: IntakeText } | { ok: false; error: IntakeTextError } {
  for (const field of ["name", "phone", "situation"] as const) {
    const raw = input[field];
    if (raw !== undefined && raw !== null && typeof raw !== "string") return { ok: false, error: { field, code: "type" } };
  }
  const situationRaw = typeof input.situation === "string" ? input.situation.trim() : "";
  if (situationRaw.length > INTAKE_SITUATION_MAX) return { ok: false, error: { field: "situation", code: "too_long" } };
  if (findLikelyIdentifiers(situationRaw).length) return { ok: false, error: { field: "situation", code: "identifier" } };

  const name = clean(input.name);
  if (name.length > INTAKE_NAME_MAX) return { ok: false, error: { field: "name", code: "too_long" } };
  if (findLikelyIdentifiers(name).length || /\d{3,}/.test(name)) return { ok: false, error: { field: "name", code: "identifier" } };

  const phoneRaw = clean(input.phone);
  const phone = phoneRaw ? normalizeUsPhone(phoneRaw) : null;
  if (phoneRaw && !phone) return { ok: false, error: { field: "phone", code: "invalid" } };

  return { ok: true, value: { name: name || null, phone, situation: situationRaw || null } };
}

const MESSAGES: Record<IntakeTextError["field"], Partial<Record<IntakeTextError["code"], { en: string; es: string }>>> = {
  situation: {
    too_long: { en: `Keep "tell us more" to ${INTAKE_SITUATION_MAX} characters.`, es: `Escriba ${INTAKE_SITUATION_MAX} caracteres o menos en "cuéntenos más".` },
    identifier: { en: 'Please take phone numbers, emails, birth dates and ID numbers out of "tell us more". Use the phone field for your number.', es: 'Quite teléfonos, correos, fechas de nacimiento y números de identificación de "cuéntenos más". Use el campo de teléfono para su número.' },
    type: { en: "Check the details and try again.", es: "Revise los datos e intente de nuevo." },
  },
  name: {
    too_long: { en: `Keep the name to ${INTAKE_NAME_MAX} characters.`, es: `El nombre debe tener ${INTAKE_NAME_MAX} caracteres o menos.` },
    identifier: { en: "Put only a name in the name field (no numbers or emails).", es: "Escriba solo un nombre (sin números ni correos)." },
    type: { en: "Check the name and try again.", es: "Revise el nombre e intente de nuevo." },
  },
  phone: {
    invalid: { en: "Enter a 10-digit phone number, or choose another way to reach you.", es: "Escriba un teléfono de 10 dígitos o elija otra forma de contacto." },
    type: { en: "Check the phone number and try again.", es: "Revise el teléfono e intente de nuevo." },
  },
};

export function intakeTextMessage(error: IntakeTextError, language: "en" | "es" = "en") {
  const entry = MESSAGES[error.field][error.code] || MESSAGES[error.field].type!;
  return entry[language];
}
