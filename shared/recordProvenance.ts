/**
 * Honest record facts for the client resource finder.
 *
 * Brief claims: C7 (currency and provenance), C4 (document friction),
 * C3/C8 (referral rules, single-channel fragility) and C6 (separate failure
 * states). Everything is derived from the record. When the record does not
 * say, the answer is "not publicly stated" or "unknown" — never a blank, and
 * never a guess. Nothing here scores or ranks providers.
 */
import { isVerified } from "./providerAccess";

export type Language = "en" | "es";

/** A record older than this many days is labelled "may be out of date". */
export const STALE_AFTER_DAYS = 90;

export type ProvenanceFields = {
  source?: string | null;
  source_url?: string | null;
  last_verified?: string | null;
  compiled_date?: string | null;
  verification_status?: string | null;
  verification_date?: string | null;
};

export type Provenance = {
  /** True for the bundled demo records ("sample data"). */
  sample: boolean;
  /** Plain label for where the record came from, or null when not stated. */
  sourceLabel: string | null;
  /** Safe http(s) link to the source, or null. */
  sourceUrl: string | null;
  /** Date a person last checked the record (YYYY-MM-DD), or null. */
  lastVerified: string | null;
  /** Date used to judge age: last check, else the date the record was compiled. */
  referenceDate: string | null;
  /** Whole days since referenceDate, or null when no date is known. */
  ageDays: number | null;
  /** Past the threshold, or no date at all. */
  stale: boolean;
  /** Checked by a person, not sample data, and not stale. */
  verified: boolean;
};

function parseDay(value: string | null | undefined): Date | null {
  const text = (value || "").trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function safeUrl(value: string | null | undefined): string | null {
  const text = (value || "").trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function isSampleRecord(record: ProvenanceFields) {
  return /sample/i.test(record.source || "");
}

export function daysSince(value: string | null | undefined, now: Date): number | null {
  const date = parseDay(value);
  if (!date) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((today.getTime() - date.getTime()) / 86_400_000));
}

export function provenance(record: ProvenanceFields, now: Date = new Date()): Provenance {
  const sample = isSampleRecord(record);
  // Sample records were never checked by a person, whatever their status says.
  const lastVerified = sample ? null : (parseDay(record.last_verified) ? record.last_verified!.slice(0, 10) : isVerified(record) && parseDay(record.verification_date) ? record.verification_date!.slice(0, 10) : null);
  const referenceDate = lastVerified || (parseDay(record.compiled_date) ? record.compiled_date!.slice(0, 10) : null);
  const ageDays = daysSince(referenceDate, now);
  const stale = ageDays === null || ageDays > STALE_AFTER_DAYS;
  return {
    sample,
    sourceLabel: sample ? "sample data" : (record.source || "").trim() || null,
    sourceUrl: safeUrl(record.source_url),
    lastVerified,
    referenceDate,
    ageDays,
    stale,
    verified: !sample && Boolean(lastVerified) && !stale,
  };
}

export function formatDay(value: string, language: Language) {
  const date = parseDay(value);
  if (!date) return value;
  return date.toLocaleDateString(language === "es" ? "es-US" : "en-US", { year: "numeric", month: "short", day: "numeric" });
}

/** The value, or "Not publicly stated" — never a blank. */
export function orNotStated(value: string | null | undefined, language: Language) {
  const text = (value || "").trim();
  if (!text || /^unknown$/i.test(text)) return language === "es" ? "No lo dicen públicamente" : "Not publicly stated";
  return text;
}

// ─── Documents ────────────────────────────────────────────────────────────

export const DOCUMENT_STATES = ["required", "alternative_accepted", "not_required", "not_stated", "unknown"] as const;
export type DocumentState = (typeof DOCUMENT_STATES)[number];

export type DocumentRequirement = { document: string; state: DocumentState; alternative?: string | null };

export type DocumentFields = {
  documents_required?: string[] | null;
  document_alternatives?: string[] | null;
  document_requirements?: Array<{ document?: string; state?: string; alternative?: string | null }> | null;
};

export const DOCUMENT_STATE_LABELS: Record<Language, Record<DocumentState, string>> = {
  en: {
    required: "Needed",
    alternative_accepted: "Other papers OK",
    not_required: "Not needed",
    not_stated: "Not publicly stated",
    unknown: "Unknown — ask first",
  },
  es: {
    required: "Lo piden",
    alternative_accepted: "Aceptan otros papeles",
    not_required: "No se necesita",
    not_stated: "No lo dicen públicamente",
    unknown: "No se sabe — pregunte",
  },
};

const DOCUMENT_WORDS = /\b(id|ids|card|proof|letter|forms?|docs?|documents?|papers?|income|benefits|status|certificate|insurance|referral|ssn|social security|birth|license|passport|verification|assessment)\b/i;

const GENERIC_DOCUMENT = "ID and papers";

/** Display name for a document, translating the generic placeholder. */
export function documentLabel(document: string, language: Language) {
  return document === GENERIC_DOCUMENT && language === "es" ? "Identificación y papeles" : document;
}

/** True when a listed item is a document, not a house rule like "pets" or "capacity". */
export function isDocumentLike(item: string) {
  return DOCUMENT_WORDS.test(item);
}

/**
 * Each document a listing mentions, coded into one of five states.
 * A record may carry explicit `document_requirements`; otherwise the state is
 * derived conservatively from `documents_required` / `document_alternatives`.
 */
export function documentRequirements(record: DocumentFields, language: Language = "en"): DocumentRequirement[] {
  const es = language === "es";
  const explicit = (record.document_requirements || [])
    .filter((item) => item && item.document && (DOCUMENT_STATES as readonly string[]).includes(item.state || ""))
    .map((item) => ({ document: String(item.document), state: item.state as DocumentState, alternative: item.alternative || null }));
  if (explicit.length) return explicit;

  const docs = (record.documents_required || []).map((item) => (item || "").trim()).filter(Boolean);
  const alternatives = (record.document_alternatives || []).filter(Boolean);
  const selfAttestation = alternatives.some((item) => /self-attestation accepted/i.test(item));
  if (!docs.length) return [{ document: GENERIC_DOCUMENT, state: "not_stated" }];
  if (docs.every((item) => /none required/i.test(item))) return [{ document: GENERIC_DOCUMENT, state: "not_required" }];

  const parts = docs
    .filter((item) => !/none required/i.test(item))
    .flatMap((item) => item.split(/\s*;\s*/))
    .map((item) => item.trim())
    .filter((item) => item && isDocumentLike(item));
  if (!parts.length) return [{ document: GENERIC_DOCUMENT, state: "not_stated" }];

  return parts.map((item): DocumentRequirement => {
    if (/if available/i.test(item)) return { document: item.replace(/\s*if available/i, "").trim() || "ID", state: "alternative_accepted", alternative: es ? "No se necesita si no la tiene" : "Not needed if you don't have it" };
    if (/\bmay\b|var(y|ies)|if applicable/i.test(item)) return { document: item, state: "unknown" };
    if (/alternatives?|voucher/i.test(item)) return { document: item, state: "alternative_accepted", alternative: es ? "Pregunte qué otros papeles aceptan" : "Ask which other papers they take" };
    if (/\bid\b/i.test(item) && selfAttestation) return { document: item, state: "alternative_accepted", alternative: es ? "Su propia declaración firmada (autodeclaración)" : "Your own signed statement (self-attestation)" };
    return { document: item, state: "required" };
  });
}

/** House rules a listing mentions that are not documents (pets, check-in time, capacity…). */
export function rulesToAskAbout(record: DocumentFields): string[] {
  return (record.documents_required || [])
    .flatMap((item) => (item || "").split(/\s*;\s*/))
    .map((item) => item.trim())
    .filter((item) => item && !/none required/i.test(item) && !isDocumentLike(item));
}

/** True when any listed document is needed or unclear, so ID help is useful. */
export function idHelpRelevant(requirements: DocumentRequirement[]) {
  return requirements.some((item) => item.state !== "not_required" && /\bid\b|papers|documents?/i.test(item.document));
}

/**
 * General guidance only. The repo has no confirmed DMV page link, so this is
 * text only (see brief item (c)3).
 */
export const ID_FEE_HELP: Record<Language, { title: string; body: string }> = {
  en: {
    title: "No ID, or can't pay for one?",
    body: "In California, people who are homeless can often get a state ID card for no fee. People with low income may pay a lower fee. Ask at the DMV. A case manager, shelter, or 211 can help you with the form.",
  },
  es: {
    title: "¿No tiene ID o no puede pagarla?",
    body: "En California, las personas sin hogar a menudo pueden obtener una tarjeta de identificación estatal sin costo. Las personas con bajos ingresos pueden pagar menos. Pregunte en el DMV. Un administrador de caso, un refugio o el 211 le pueden ayudar con el formulario.",
  },
};

// ─── Referral rules ───────────────────────────────────────────────────────

export type ReferralFields = DocumentFields & {
  referral_required?: string | null;
  self_referral_route?: string | null;
  prerequisites?: string[] | null;
};

export type ReferralState = "required" | "not_required" | "not_stated";

export type ReferralInfo = { state: ReferralState; selfReferral: string; prerequisites: string[] };

export function referralInfo(record: ReferralFields, language: Language = "en"): ReferralInfo {
  const raw = (record.referral_required || "").trim().toLowerCase();
  const state: ReferralState = raw === "yes" || raw === "required" ? "required" : raw === "no" || raw === "not applicable" || raw === "not required" ? "not_required" : "not_stated";
  const es = language === "es";
  const prerequisites = [
    ...(record.prerequisites || []),
    ...(record.documents_required || []).flatMap((item) => (item || "").split(/\s*;\s*/)).filter((item) => /referral form|assessment|authorization/i.test(item)),
  ].map((item) => item.trim()).filter(Boolean);
  const stated = (record.self_referral_route || "").trim();
  const selfReferral = stated
    ? stated
    : state === "required"
      ? (es ? "Llame y pregunte si puede referirse usted mismo. El 211 le puede decir quién puede hacer la referencia." : "Call and ask if you can refer yourself. 211 can tell you who can refer you.")
      : state === "not_required"
        ? (es ? "No necesita referencia. Puede llamar o ir usted mismo." : "No referral needed. You can call or go yourself.")
        : (es ? "No dicen si necesita referencia. Pregunte cuando llame." : "They don't say if you need a referral. Ask when you call.");
  return { state, selfReferral, prerequisites: Array.from(new Set(prerequisites)) };
}

export const REFERRAL_STATE_LABELS: Record<Language, Record<ReferralState, string>> = {
  en: { required: "Referral needed", not_required: "No referral needed", not_stated: "Referral: not publicly stated" },
  es: { required: "Necesita referencia", not_required: "No necesita referencia", not_stated: "Referencia: no lo dicen públicamente" },
};

// ─── Try Next ─────────────────────────────────────────────────────────────

export type RouteFields = {
  record_id: string;
  org_name: string;
  phone?: string | null;
  website?: string | null;
  address?: string | null;
  walk_in_allowed?: string | null;
  document_alternatives?: string[] | null;
};

export type AlternateRoute = { kind: "call" | "website" | "walk_in" | "call_211"; label: string; href: string | null };

/** Every way to reach this service, plus 211, so one dead channel is not a dead end. */
export function alternateRoutes(record: RouteFields, language: Language = "en"): AlternateRoute[] {
  const es = language === "es";
  const routes: AlternateRoute[] = [];
  const phone = (record.phone || "").trim();
  if (phone) routes.push({ kind: "call", label: es ? `Llamar ${phone}` : `Call ${phone}`, href: `tel:${phone.replace(/[^0-9+]/g, "")}` });
  const site = safeUrl(record.website && !/^https?:/i.test(record.website) ? `https://${record.website}` : record.website);
  if (site) routes.push({ kind: "website", label: es ? "Ver su sitio web" : "Visit their website", href: site });
  const walkIn = (record.walk_in_allowed || "").trim().toLowerCase() === "yes" || (record.document_alternatives || []).some((item) => /walk-?in welcome|first-come/i.test(item));
  if (walkIn && (record.address || "").trim()) routes.push({ kind: "walk_in", label: es ? `Ir en persona: ${record.address}` : `Walk in: ${record.address}`, href: null });
  routes.push({ kind: "call_211", label: es ? "Llamar al 211 (ayuda gratis, 24 horas)" : "Call 211 (free help, 24 hours)", href: "tel:211" });
  return routes;
}

export const FAILURE_REASONS = ["wrong_number", "closed", "turned_away"] as const;
export type FailureReason = (typeof FAILURE_REASONS)[number];

export const FAILURE_COPY: Record<Language, Record<FailureReason, { button: string; message: string }>> = {
  en: {
    wrong_number: { button: "Wrong number", message: "The number did not work. That is a problem with this listing, not with you. Try another way to reach them, or a similar place below." },
    closed: { button: "They were closed", message: "They were closed. Hours can change. Try a similar place below, or call 211." },
    turned_away: { button: "They couldn't help me", message: "They could not help you this time. That is not your fault. Try a similar place below, or call 211 to talk to someone." },
  },
  es: {
    wrong_number: { button: "Número equivocado", message: "El número no funcionó. Es un problema de este listado, no suyo. Pruebe otra forma de contactarlos o un lugar parecido abajo." },
    closed: { button: "Estaba cerrado", message: "Estaba cerrado. Los horarios pueden cambiar. Pruebe un lugar parecido abajo o llame al 211." },
    turned_away: { button: "No me pudieron ayudar", message: "No le pudieron ayudar esta vez. No es su culpa. Pruebe un lugar parecido abajo o llame al 211 para hablar con alguien." },
  },
};

/**
 * Similar services for "Try Next". Same need category, excluding this record.
 * Ordered by name — never by a provider score.
 */
export function similarServices<T extends { record_id: string; org_name: string }>(record: T, all: T[], categoryOf: (item: T) => string, limit = 3): T[] {
  const category = categoryOf(record);
  return all
    .filter((item) => item.record_id !== record.record_id && categoryOf(item) === category)
    .sort((a, b) => a.org_name.localeCompare(b.org_name))
    .slice(0, limit);
}

// ─── Next-step summary ────────────────────────────────────────────────────

export type SummaryFields = ProvenanceFields & ReferralFields & RouteFields & { program_name?: string | null; hours?: string | null };

/**
 * Plain-text summary to share with a navigator or write down. It holds only
 * public listing facts — no name, phone, or anything about the person.
 */
export function nextStepSummary(record: SummaryFields, options: { language: Language; nextStep: string; now?: Date }): string {
  const { language, nextStep } = options;
  const es = language === "es";
  const prov = provenance(record, options.now);
  const docs = documentRequirements(record, language);
  const referral = referralInfo(record, language);
  const labels = DOCUMENT_STATE_LABELS[language];
  const docText = docs.map((item) => `${documentLabel(item.document, language)} (${labels[item.state]})`).join("; ");
  const sourceText = prov.sample
    ? (es ? "Datos de muestra — no revisados por personal" : "Sample data — not checked by staff")
    : prov.lastVerified
      ? `${es ? "Revisado" : "Last checked"} ${prov.lastVerified}`
      : (es ? "Fecha de revisión no publicada" : "Last-checked date not publicly stated");
  return [
    `${es ? "Servicio" : "Service"}: ${record.org_name}${record.program_name ? ` — ${record.program_name}` : ""}`,
    `${es ? "Contacto" : "Contact"}: ${orNotStated(record.phone, language)}`,
    `${es ? "Dirección" : "Address"}: ${orNotStated(record.address, language)}`,
    `${es ? "Horario" : "Hours"}: ${orNotStated(record.hours, language)}`,
    `${es ? "Papeles" : "Papers"}: ${docText}`,
    `${REFERRAL_STATE_LABELS[language][referral.state]}. ${referral.selfReferral}`,
    `${es ? "Siguiente paso" : "Next step"}: ${nextStep}`,
    `${es ? "Fuente" : "Source"}: ${sourceText}${prov.stale ? (es ? " · puede estar desactualizado" : " · may be out of date") : ""}`,
    es ? "Estar en la lista no garantiza el servicio." : "A listing does not guarantee service.",
  ].join("\n");
}
