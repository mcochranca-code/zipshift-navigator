/**
 * Privacy rule 5, safe display (MtR Ethics 5): domestic-violence and other
 * sensitive-location services are never shown in the public finder. People
 * see a hotline-only card instead, which works without revealing a location.
 *
 * Matching is on the listing's own words (name, program, category, address),
 * never on anything about the person.
 */

const SENSITIVE_PATTERNS: RegExp[] = [
  /domestic[\s-]*violence/i,
  /violencia\s+dom[eé]stica/i,
  /\bdv\b/i,
  /sexual\s+assault/i,
  /rape\s+crisis/i,
  /human\s+trafficking/i,
  /\btrafficking\s+(?:survivor|victim|support)/i,
  /safe\s*house/i,
  /confidential\s+(?:location|shelter|address)/i,
  /women'?s\s+(?:center|shelter|refuge)/i,
  /women[’']s\s+(?:center|shelter|refuge)/i,
  /family\s+justice\s+center/i,
  /\bhaven\s+women/i,
];

type ListingText = object;
const FIELDS = ["org_name", "program_name", "service_category", "address", "name", "category", "subcategory", "programName"] as const;

function listingText(listing: ListingText) {
  const record = listing as Record<string, unknown>;
  return FIELDS.map((field) => (typeof record[field] === "string" ? (record[field] as string) : "")).join(" \u2022 ");
}

/** True when a listing is a domestic-violence or other sensitive-location service. */
export function isSensitiveLocation(listing: ListingText | null | undefined): boolean {
  if (!listing) return false;
  const text = listingText(listing);
  return SENSITIVE_PATTERNS.some((pattern) => pattern.test(text));
}

/** Drops sensitive-location listings from a public list. */
export function withoutSensitiveLocations<T extends ListingText>(listings: readonly T[]): T[] {
  return listings.filter((listing) => !isSensitiveLocation(listing));
}

/** True when what someone searched for is about domestic violence or a related safety need. */
export function isSafetySearch(query: string): boolean {
  const text = query.trim();
  if (!text) return false;
  return SENSITIVE_PATTERNS.some((pattern) => pattern.test(text)) || /\b(abuse|abusive|abuser|violence|stalking|stalker|unsafe at home|restraining order|abuso|violencia|maltrato|orden de restricci[oó]n)\b/i.test(text);
}

/** Hotline-only card content: no addresses, ever. */
export const DV_HOTLINE = {
  phone: "1-800-799-7233",
  tel: "tel:18007997233",
  textNumber: "88788",
  textWord: "START",
  sms: "sms:88788?&body=START",
  web: "https://www.thehotline.org/",
} as const;

export const DV_HOTLINE_COPY = {
  en: {
    title: "Safety help, any time",
    body: "To keep people safe, we don't show where safety programs are. The National Domestic Violence Hotline is free and open 24 hours. They can help you find a safe place nearby.",
    call: "Call 1-800-799-7233",
    text: "Text START to 88788",
    emergency: "In danger right now? Call 911.",
    note: "Hidden from this list: domestic violence and other safety programs.",
  },
  es: {
    title: "Ayuda para su seguridad, a toda hora",
    body: "Para proteger a las personas, no mostramos dónde están los programas de seguridad. La Línea Nacional contra la Violencia Doméstica es gratis y abre 24 horas. Le pueden ayudar a encontrar un lugar seguro cerca.",
    call: "Llame al 1-800-799-7233",
    text: "Envíe START al 88788",
    emergency: "¿Está en peligro ahora? Llame al 911.",
    note: "Ocultos en esta lista: programas de violencia doméstica y otros de seguridad.",
  },
} as const;
