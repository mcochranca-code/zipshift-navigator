import { describe, expect, it } from "vitest";
import providers from "../client/src/data/providers.json";
import directory from "../server/data/directory-resources.json";
import { DV_HOTLINE, DV_HOTLINE_COPY, isSafetySearch, isSensitiveLocation, withoutSensitiveLocations } from "./sensitiveLocations";

describe("safe display (Privacy 5)", () => {
  it("flags domestic-violence and other sensitive-location listings", () => {
    expect(isSensitiveLocation({ org_name: "HAVEN / Haven Women's Center of Stanislaus", service_category: "Domestic Violence / Safety" })).toBe(true);
    expect(isSensitiveLocation({ name: "Haven Women’s Center - Turlock Outreach", category: "Domestic Violence Services", address: "Confidential Location – Turlock, CA" })).toBe(true);
    expect(isSensitiveLocation({ org_name: "Valley Rape Crisis Line" })).toBe(true);
    expect(isSensitiveLocation({ org_name: "Safe House for Youth" })).toBe(true);
    expect(isSensitiveLocation({ org_name: "Modesto Gospel Mission", service_category: "Emergency Shelter" })).toBe(false);
    expect(isSensitiveLocation({ org_name: "Turlock Police Department - Community Services", program_name: "Community outreach, victim services" })).toBe(false);
  });

  it("removes every DV listing from the bundled public data", () => {
    const shown = withoutSensitiveLocations(providers as Array<Record<string, unknown>>);
    expect(shown.length).toBe(providers.length - 2);
    expect(JSON.stringify(shown)).not.toMatch(/Haven|Domestic Violence/i);
    expect(JSON.stringify(withoutSensitiveLocations(directory as Array<Record<string, unknown>>))).not.toMatch(/Haven|Confidential Location/i);
  });

  it("recognizes safety searches in English and Spanish", () => {
    expect(isSafetySearch("domestic violence")).toBe(true);
    expect(isSafetySearch("my partner is abusive")).toBe(true);
    expect(isSafetySearch("violencia doméstica")).toBe(true);
    expect(isSafetySearch("food pantry")).toBe(false);
  });

  it("hotline card is phone/text only, with no address", () => {
    expect(DV_HOTLINE.phone).toBe("1-800-799-7233");
    expect(DV_HOTLINE.textWord).toBe("START");
    expect(DV_HOTLINE.textNumber).toBe("88788");
    for (const copy of [DV_HOTLINE_COPY.en, DV_HOTLINE_COPY.es]) {
      expect(copy.call).toContain("1-800-799-7233");
      expect(copy.text).toMatch(/START.*88788/);
    }
  });
});
