/**
 * ZipShift section themes (owner decision 2026-12-10).
 *
 * ZipShift is BLUE by default: navy titles, royal-blue primary. Entering
 * GreenBook (the directory of community records) switches the UI to the GREEN
 * palette (deep forest green); leaving GreenBook switches back to blue.
 *
 * The palette lives on `<html data-theme="blue|green">` as CSS variables in
 * `client/src/styles/tokens.css`. This file is the TypeScript source of truth
 * for those values: `appTheme.test.ts` parses tokens.css and fails when the two
 * drift, and checks every text/background pair at 4.5:1 and every UI part
 * (control borders, icon circles, focus ring) at 3:1.
 */
import { MIN_TEXT_CONTRAST, contrastRatio } from "../../../shared/contrast";

export type AppTheme = "blue" | "green";
export type ColorMode = "light" | "dark";

export const TILE_IDS = ["search", "map", "greenbook", "aor", "saved"] as const;
export type TileId = (typeof TILE_IDS)[number];

export type ThemePalette = {
  title: string;
  text: string;
  muted: string;
  surface: string;
  surfaceMuted: string;
  primary: string;
  primaryStrong: string;
  onPrimary: string;
  primarySoft: string;
  hero: string;
  onHero: string;
  onHeroMuted: string;
  controlBorder: string;
  focus: string;
  tiles: Record<TileId, { bg: string; icon: string; onIcon: string }>;
};

const LIGHT_TILES: ThemePalette["tiles"] = {
  search: { bg: "#eaf1ff", icon: "#1d4ed8", onIcon: "#ffffff" },
  map: { bg: "#e6f4fb", icon: "#0369a1", onIcon: "#ffffff" },
  greenbook: { bg: "#e7f4ec", icon: "#166534", onIcon: "#ffffff" },
  aor: { bg: "#fdf3dc", icon: "#92400e", onIcon: "#ffffff" },
  saved: { bg: "#efeafb", icon: "#5b21b6", onIcon: "#ffffff" },
};

const DARK_TILES: ThemePalette["tiles"] = {
  search: { bg: "#1f2937", icon: "#93c5fd", onIcon: "#111827" },
  map: { bg: "#1f2937", icon: "#7dd3fc", onIcon: "#111827" },
  greenbook: { bg: "#1f2937", icon: "#86efac", onIcon: "#111827" },
  aor: { bg: "#1f2937", icon: "#fcd34d", onIcon: "#111827" },
  saved: { bg: "#1f2937", icon: "#c4b5fd", onIcon: "#111827" },
};

export const PALETTES: Record<AppTheme, Record<ColorMode, ThemePalette>> = {
  blue: {
    light: {
      title: "#0b1f4d", text: "#142846", muted: "#4a5b78", surface: "#ffffff", surfaceMuted: "#f5f8fd",
      primary: "#1d4ed8", primaryStrong: "#1e40af", onPrimary: "#ffffff", primarySoft: "#eaf1ff",
      hero: "#0b2a66", onHero: "#ffffff", onHeroMuted: "#c7d7f5",
      controlBorder: "#6b7a94", focus: "#1d4ed8", tiles: LIGHT_TILES,
    },
    dark: {
      title: "#e0e9ff", text: "#f9fafb", muted: "#cbd5e1", surface: "#111827", surfaceMuted: "#1f2937",
      primary: "#93c5fd", primaryStrong: "#bfdbfe", onPrimary: "#0b1f4d", primarySoft: "#1e2f52",
      hero: "#0b1d3f", onHero: "#ffffff", onHeroMuted: "#c7d7f5",
      controlBorder: "#8a97ab", focus: "#93c5fd", tiles: DARK_TILES,
    },
  },
  green: {
    // Official GreenBook UI template (COM-GB-UIUX-GOAL-001 C): Deep Green #1E5A3A,
    // Paper #FFFDF7 surfaces on a Cream #F7F4EC page, Text #1A1A1A, Stone #E6E2D8
    // on the header. Muted text is a darker warm stone (#5B5548) because Sage
    // #4F7A5A is under 4.5:1 on Cream; Sage is used for icons only (GREENBOOK_ACCENTS).
    light: {
      title: "#1e5a3a", text: "#1a1a1a", muted: "#5b5548", surface: "#fffdf7", surfaceMuted: "#f7f4ec",
      primary: "#1e5a3a", primaryStrong: "#174a2f", onPrimary: "#ffffff", primarySoft: "#eaf2df",
      hero: "#1e5a3a", onHero: "#ffffff", onHeroMuted: "#e6e2d8",
      controlBorder: "#7a7466", focus: "#1e5a3a", tiles: LIGHT_TILES,
    },
    dark: {
      title: "#dcfce7", text: "#f9fafb", muted: "#cbd5e1", surface: "#111827", surfaceMuted: "#1f2937",
      primary: "#86efac", primaryStrong: "#bbf7d0", onPrimary: "#052e16", primarySoft: "#173a27",
      hero: "#0b2a1d", onHero: "#ffffff", onHeroMuted: "#cde8d7",
      controlBorder: "#8a97ab", focus: "#86efac", tiles: DARK_TILES,
    },
  },
};

/**
 * GreenBook-only accents from the official UI template, published on
 * `[data-section="greenbook"]` in tokens.css (appTheme.test.ts keeps the two in
 * sync). Gold never carries text on a light surface (2.2:1): it is a fill behind
 * dark text/glyphs, or the rule on the deep-green header.
 */
export type GreenbookAccents = { sage: string; gold: string; onGold: string; goldSoft: string; onGoldSoft: string; stone: string };
export const GREENBOOK_ACCENTS: Record<ColorMode, GreenbookAccents> = {
  light: { sage: "#4f7a5a", gold: "#d4a72c", onGold: "#1a1a1a", goldSoft: "#fbf3dc", onGoldSoft: "#1a1a1a", stone: "#e6e2d8" },
  dark: { sage: "#9cc3a5", gold: "#e0b84a", onGold: "#111827", goldSoft: "#3a3020", onGoldSoft: "#f9fafb", stone: "#374151" },
};

export function greenbookAccentVariables(accents: GreenbookAccents): Record<string, string> {
  return {
    "--zs-gb-sage": accents.sage,
    "--zs-gb-gold": accents.gold,
    "--zs-gb-on-gold": accents.onGold,
    "--zs-gb-gold-soft": accents.goldSoft,
    "--zs-gb-on-gold-soft": accents.onGoldSoft,
    "--zs-gb-stone": accents.stone,
  };
}

/** GreenBook accent pairs that carry meaning, checked against the green palette of the same mode. */
export function greenbookAccentPairs(mode: ColorMode): ContrastPair[] {
  const a = GREENBOOK_ACCENTS[mode];
  const p = PALETTES.green[mode];
  return [
    { label: "glyph on gold status icon", fg: a.onGold, bg: a.gold, min: MIN_TEXT_CONTRAST },
    { label: "text on gold status row", fg: a.onGoldSoft, bg: a.goldSoft, min: MIN_TEXT_CONTRAST },
    { label: "sage icon on surface", fg: a.sage, bg: p.surface, min: 3 },
    { label: "sage icon on muted surface", fg: a.sage, bg: p.surfaceMuted, min: 3 },
    { label: "gold rule on header", fg: a.gold, bg: p.hero, min: 3 },
  ];
}

/** CSS custom property each palette value is published under. */
export function themeCssVariables(palette: ThemePalette): Record<string, string> {
  const vars: Record<string, string> = {
    "--zs-theme-title": palette.title,
    "--zs-theme-text": palette.text,
    "--zs-theme-muted": palette.muted,
    "--zs-theme-surface": palette.surface,
    "--zs-theme-surface-muted": palette.surfaceMuted,
    "--zs-theme-primary": palette.primary,
    "--zs-theme-primary-strong": palette.primaryStrong,
    "--zs-theme-on-primary": palette.onPrimary,
    "--zs-theme-primary-soft": palette.primarySoft,
    "--zs-theme-hero": palette.hero,
    "--zs-theme-on-hero": palette.onHero,
    "--zs-theme-on-hero-muted": palette.onHeroMuted,
    "--zs-theme-control-border": palette.controlBorder,
    "--zs-theme-focus": palette.focus,
  };
  for (const id of TILE_IDS) {
    vars[`--zs-tile-${id}-bg`] = palette.tiles[id].bg;
    vars[`--zs-tile-${id}-icon`] = palette.tiles[id].icon;
    vars[`--zs-tile-${id}-on-icon`] = palette.tiles[id].onIcon;
  }
  return vars;
}

export type ContrastPair = { label: string; fg: string; bg: string; min: number };

/** Every foreground/background pairing the themed UI draws. Text is 4.5:1, UI parts 3:1. */
export function contrastPairs(palette: ThemePalette): ContrastPair[] {
  const text = (label: string, fg: string, bg: string): ContrastPair => ({ label, fg, bg, min: MIN_TEXT_CONTRAST });
  const ui = (label: string, fg: string, bg: string): ContrastPair => ({ label, fg, bg, min: 3 });
  const pairs: ContrastPair[] = [
    text("title on surface", palette.title, palette.surface),
    text("title on muted surface", palette.title, palette.surfaceMuted),
    text("text on surface", palette.text, palette.surface),
    text("text on muted surface", palette.text, palette.surfaceMuted),
    text("muted text on surface", palette.muted, palette.surface),
    text("muted text on muted surface", palette.muted, palette.surfaceMuted),
    text("primary link on surface", palette.primary, palette.surface),
    text("primary link on muted surface", palette.primary, palette.surfaceMuted),
    text("strong primary on surface", palette.primaryStrong, palette.surface),
    text("button label on primary", palette.onPrimary, palette.primary),
    text("primary on selected card", palette.primary, palette.primarySoft),
    text("title on selected card", palette.title, palette.primarySoft),
    text("text on selected card", palette.text, palette.primarySoft),
    text("muted on selected card", palette.muted, palette.primarySoft),
    text("header text", palette.onHero, palette.hero),
    text("header subtitle", palette.onHeroMuted, palette.hero),
    ui("control border on surface", palette.controlBorder, palette.surface),
    ui("control border on muted surface", palette.controlBorder, palette.surfaceMuted),
    ui("selected radio on selected card", palette.primary, palette.primarySoft),
    ui("focus ring on surface", palette.focus, palette.surface),
    ui("focus ring on muted surface", palette.focus, palette.surfaceMuted),
  ];
  for (const id of TILE_IDS) {
    const tile = palette.tiles[id];
    pairs.push(
      text(`${id} tile title`, palette.title, tile.bg),
      text(`${id} tile description`, palette.muted, tile.bg),
      ui(`${id} tile icon circle`, tile.icon, tile.bg),
      ui(`${id} tile glyph`, tile.onIcon, tile.icon),
      ui(`${id} tile focus ring`, palette.focus, tile.bg),
    );
  }
  return pairs;
}

/** Pairs below their minimum, with the measured ratio. Empty means the palette passes. */
export function failingPairs(palette: ThemePalette) {
  return contrastPairs(palette)
    .map((pair) => ({ ...pair, ratio: contrastRatio(pair.fg, pair.bg) ?? 0 }))
    .filter((pair) => pair.ratio < pair.min);
}

/** Screens that belong to GreenBook, the directory section. Everything else is ZipShift blue. */
const GREENBOOK_SCREENS = new Set(["client-directory", "greenbook"]);

/** Theme for the current section/route. Unknown or missing screens fall back to blue. */
export function themeForScreen(screen: string | null | undefined): AppTheme {
  return screen && GREENBOOK_SCREENS.has(screen) ? "green" : "blue";
}

/**
 * Agency custom brand colour (PR 2 rules): a colour under 4.5:1 against white
 * is rejected, so the themed palette is used instead. Returns the colour to
 * apply, or null to fall back to the theme.
 */
export function agencyBrandColor(value: string | null | undefined): string | null {
  if (!value) return null;
  const ratio = contrastRatio(value.trim(), "#ffffff");
  return ratio !== null && ratio >= MIN_TEXT_CONTRAST ? value.trim() : null;
}

/** Sets `<html data-theme>` and the browser chrome colour. Safe to call repeatedly. */
export function applyAppTheme(theme: AppTheme, mode: ColorMode = "light") {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (root.dataset.theme !== theme) root.dataset.theme = theme;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = PALETTES[theme][mode].hero;
}
