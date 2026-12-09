import { describe, expect, it } from "vitest";
import { brandColorContrastError, normalizeGlobalEditorSettings } from "./index";
import { contrastRatio } from "../shared/contrast";

describe("global editor settings", () => {
  it("keeps invalid colors and out-of-range scales within safe defaults", () => {
    const settings = normalizeGlobalEditorSettings({
      brandColor: "javascript:alert(1)",
      accentColor: "#123456",
      surfaceColor: "#abcdef",
      textScale: 9,
      radiusScale: 0.1,
      sidebarDefaultCollapsed: true,
    });
    expect(settings.brandColor).toBe("#0d8077");
    expect(settings.accentColor).toBe("#123456");
    expect(settings.surfaceColor).toBe("#abcdef");
    expect(settings.textScale).toBe(1.2);
    expect(settings.radiusScale).toBe(0.75);
    expect(settings.sidebarDefaultCollapsed).toBe(true);
  });

  it("preserves supported values for a reversible editor update", () => {
    expect(normalizeGlobalEditorSettings({
      brandColor: "#102030",
      accentColor: "#405060",
      surfaceColor: "#f0f0f0",
      textScale: 1.1,
      radiusScale: 1.2,
      sidebarDefaultCollapsed: false,
    })).toEqual({
      brandColor: "#102030",
      accentColor: "#405060",
      surfaceColor: "#f0f0f0",
      textScale: 1.1,
      radiusScale: 1.2,
      sidebarDefaultCollapsed: false,
    });
  });

  it("defaults to #0d8077, which passes 4.5:1 on white, and never serves a stored colour below it", () => {
    expect(normalizeGlobalEditorSettings({}).brandColor).toBe("#0d8077");
    expect(contrastRatio("#0d8077")!).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#159d92")!).toBeLessThan(4.5);
    expect(normalizeGlobalEditorSettings({ brandColor: "#159d92" }).brandColor).toBe("#0d8077");
  });

  it("rejects a custom brand colour under 4.5:1 with a message that states the ratio", () => {
    expect(brandColorContrastError("#159d92")).toMatch(/3\.3\d:1/);
    expect(brandColorContrastError("#ffff00")).toMatch(/at least 4\.5:1/);
    expect(brandColorContrastError("#0d8077")).toBeNull();
    expect(brandColorContrastError("#102030")).toBeNull();
    expect(brandColorContrastError(undefined)).toBeNull();
  });
});
