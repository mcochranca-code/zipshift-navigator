// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MIN_TEXT_CONTRAST, contrastRatio } from "../../../shared/contrast";
import { GREENBOOK_ACCENTS, PALETTES, agencyBrandColor, greenbookAccentPairs, greenbookAccentVariables, applyAppTheme, contrastPairs, failingPairs, themeCssVariables, themeForScreen, type AppTheme, type ColorMode } from "./appTheme";

const TOKENS_CSS = readFileSync(path.resolve(__dirname, "../styles/tokens.css"), "utf8");

/** The custom properties declared in one exact selector block of tokens.css. */
function cssBlock(selector: string): Record<string, string> {
  const start = TOKENS_CSS.indexOf(`${selector} {`);
  expect(start, `${selector} is missing from tokens.css`).toBeGreaterThanOrEqual(0);
  const body = TOKENS_CSS.slice(start + selector.length + 2, TOKENS_CSS.indexOf("}", start));
  return Object.fromEntries(Array.from(body.matchAll(/(--[\w-]+):\s*([^;]+);/g)).map((match) => [match[1], match[2].trim()]));
}

const COMBOS: Array<[AppTheme, ColorMode]> = [["blue", "light"], ["blue", "dark"], ["green", "light"], ["green", "dark"]];

describe("section themes: contrast", () => {
  it.each(COMBOS)("%s / %s: every text pair is at least 4.5:1 and every UI part at least 3:1", (theme, mode) => {
    const failures = failingPairs(PALETTES[theme][mode]);
    expect(failures.map((pair) => `${pair.label}: ${pair.fg} on ${pair.bg} = ${pair.ratio.toFixed(2)} (needs ${pair.min})`)).toEqual([]);
  });

  it("checks text at 4.5:1, UI parts at 3:1, and covers every home tile", () => {
    const pairs = contrastPairs(PALETTES.blue.light);
    expect(pairs.filter((pair) => pair.min === MIN_TEXT_CONTRAST).length).toBeGreaterThan(20);
    expect(pairs.filter((pair) => pair.min === 3).length).toBeGreaterThan(10);
    for (const tile of ["search", "map", "greenbook", "aor", "saved"]) {
      expect(pairs.some((pair) => pair.label === `${tile} tile title`)).toBe(true);
    }
  });

  it("would catch a failing pair", () => {
    const broken = { ...PALETTES.blue.light, muted: "#9ca3af" };
    expect(failingPairs(broken).map((pair) => pair.label)).toContain("muted text on surface");
  });

  it("blue is navy titles with a royal-blue primary; green follows the official GreenBook UI template", () => {
    expect(PALETTES.blue.light.primary).toBe("#1d4ed8");
    expect(PALETTES.blue.light.title).toBe("#0b1f4d");
    // Deep Green, Paper, Cream and Text from COM-GB-UIUX-GOAL-001 C.
    expect(PALETTES.green.light.primary).toBe("#1e5a3a");
    expect(PALETTES.green.light.hero).toBe("#1e5a3a");
    expect(PALETTES.green.light.surface).toBe("#fffdf7");
    expect(PALETTES.green.light.surfaceMuted).toBe("#f7f4ec");
    expect(PALETTES.green.light.text).toBe("#1a1a1a");
    expect(GREENBOOK_ACCENTS.light.sage).toBe("#4f7a5a");
    expect(GREENBOOK_ACCENTS.light.gold).toBe("#d4a72c");
    expect(GREENBOOK_ACCENTS.light.stone).toBe("#e6e2d8");
  });

  it.each(["light", "dark"] as ColorMode[])("GreenBook accents (%s) meet 4.5:1 for text and 3:1 for icons", (mode) => {
    const failures = greenbookAccentPairs(mode)
      .map((pair) => ({ ...pair, ratio: contrastRatio(pair.fg, pair.bg) ?? 0 }))
      .filter((pair) => pair.ratio < pair.min);
    expect(failures.map((pair) => `${pair.label}: ${pair.fg} on ${pair.bg} = ${pair.ratio.toFixed(2)}`)).toEqual([]);
  });
});

describe("section themes: tokens.css stays in sync", () => {
  it.each(COMBOS)("%s / %s CSS variables match appTheme.ts", (theme, mode) => {
    const selector = mode === "light" ? `:root[data-theme="${theme}"]` : `:root[data-zs-theme="dark"][data-theme="${theme}"]`;
    expect(cssBlock(selector)).toEqual(themeCssVariables(PALETTES[theme][mode]));
  });

  it.each(["light", "dark"] as ColorMode[])("GreenBook accent variables (%s) match appTheme.ts", (mode) => {
    const selector = mode === "light" ? `[data-section="greenbook"]` : `:root[data-zs-theme="dark"] [data-section="greenbook"]`;
    expect(cssBlock(selector)).toEqual(greenbookAccentVariables(GREENBOOK_ACCENTS[mode]));
  });

  it("re-points the shared brand tokens at the theme and fades the switch only without reduced motion", () => {
    const mapping = cssBlock(":root[data-theme]");
    expect(mapping["--zs-color-brand"]).toBe("var(--zs-theme-primary)");
    expect(mapping["--zs-color-on-brand"]).toBe("var(--zs-theme-on-primary)");
    expect(mapping["--zs-focus-ring-color"]).toBe("var(--zs-theme-focus)");
    expect(TOKENS_CSS).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*:root:not\(\[data-zs-motion="reduce"\]\) \.zs-theme-fade/);
  });
});

describe("section themes: switching", () => {
  it("GreenBook is green; every other section is blue", () => {
    expect(themeForScreen("client-directory")).toBe("green");
    expect(themeForScreen("greenbook")).toBe("green");
    for (const screen of ["home", "search-results", "map", "favorites", "gethelp", "referral-destination", "admin-dashboard", "", null, undefined]) {
      expect(themeForScreen(screen)).toBe("blue");
    }
  });

  it("sets data-theme on <html> and the browser chrome colour", () => {
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
    applyAppTheme("green");
    expect(document.documentElement.dataset.theme).toBe("green");
    expect(meta.content).toBe(PALETTES.green.light.hero);
    applyAppTheme("blue");
    expect(document.documentElement.dataset.theme).toBe("blue");
    expect(meta.content).toBe(PALETTES.blue.light.hero);
    meta.remove();
  });
});

describe("agency brand colour (PR 2 rule)", () => {
  it("rejects a custom colour under 4.5:1 and keeps one that passes", () => {
    expect(contrastRatio("#159d92")!).toBeLessThan(4.5);
    expect(agencyBrandColor("#159d92")).toBeNull();
    expect(agencyBrandColor("#ffff00")).toBeNull();
    expect(agencyBrandColor("not-a-colour")).toBeNull();
    expect(agencyBrandColor("")).toBeNull();
    expect(agencyBrandColor("#0d8077")).toBe("#0d8077");
    expect(agencyBrandColor("#1d4ed8")).toBe("#1d4ed8");
  });
});
