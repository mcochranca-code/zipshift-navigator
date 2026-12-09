/** WCAG 2.x contrast helpers shared by the admin colour picker and the settings API. */

export const MIN_TEXT_CONTRAST = 4.5;
export const DEFAULT_BRAND_COLOR = "#0d8077";
/** Kept as `brand-bright` for decorative use only (3.35:1 on white). */
export const DECORATIVE_BRAND_BRIGHT = "#159d92";

function channel(value: number) {
  const srgb = value / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance of a #rrggbb colour, or null when it is not one. */
export function relativeLuminance(hex: string): number | null {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!match) return null;
  const [r, g, b] = match.slice(1).map((part) => channel(parseInt(part, 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio between two #rrggbb colours (1 to 21), or null when either is invalid. */
export function contrastRatio(foreground: string, background = "#ffffff"): number | null {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  if (a === null || b === null) return null;
  const [lighter, darker] = a > b ? [a, b] : [b, a];
  return (lighter + 0.05) / (darker + 0.05);
}

/** Rounds down to two decimals so a colour is never reported as passing when it does not. */
export function formatRatio(ratio: number) {
  return `${(Math.floor(ratio * 100) / 100).toFixed(2)}:1`;
}

/** True when the colour can carry white text / sit as text on white (>= 4.5:1). */
export function meetsTextContrast(hex: string, background = "#ffffff") {
  const ratio = contrastRatio(hex, background);
  return ratio !== null && ratio >= MIN_TEXT_CONTRAST;
}
