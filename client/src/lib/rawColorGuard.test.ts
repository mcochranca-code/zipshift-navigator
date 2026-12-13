import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Screen files draw colour only from design tokens (var(--zs-…)). This fails
 * on a raw hex/rgb/hsl colour or a Tailwind palette class (slate-500,
 * rose-50…) in any screen or component file. The vendored primitives in
 * components/ui and test files are out of scope.
 * Fix by using a token: text-[var(--zs-theme-muted)], bg-[var(--zs-color-danger-soft)]…
 * (scripts/tailwind-palette-codemod.py does the mapping).
 */
const ROOT = resolve(process.cwd(), "client/src");
const SCOPES = ["components", "pages"];
const RAW = /(?<![\w-])#[0-9a-fA-F]{3,8}\b(?![\w-])|\brgba?\(|\bhsla?\(/;
const PALETTE = /(?<![\w-])(bg|text|border|divide|fill|stroke|ring|from|to|via|accent|outline|placeholder)-(slate|gray|zinc|neutral|stone|red|rose|pink|amber|yellow|orange|green|emerald|lime|teal|cyan|sky|blue|indigo|violet|purple|fuchsia)-\d{2,3}\b/;
/** Lines allowed to hold a raw colour, with the reason. */
const ALLOWED: Array<{ file: string; match: RegExp; why: string }> = [
  { file: "components/ZipShiftMap.tsx", match: /#ffffff|#fff\b/, why: "Leaflet marker HTML is a string, outside React styling" },
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "ui" ? [] : files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("no raw colours in screen files", () => {
  const hits = SCOPES.flatMap((scope) => files(join(ROOT, scope))).flatMap((path) => {
    const file = relative(ROOT, path);
    return readFileSync(path, "utf8").split("\n").flatMap((line, index) => {
      const raw = line.match(RAW) ?? line.match(PALETTE);
      if (!raw) return [];
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return [];
      if (ALLOWED.some((entry) => entry.file === file && entry.match.test(line))) return [];
      return [`${file}:${index + 1} ${raw[0]}`];
    });
  });
  it("uses tokens everywhere", () => {
    expect(hits).toEqual([]);
  });
});
