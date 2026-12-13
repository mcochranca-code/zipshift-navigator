import path from "node:path";
import { describe, expect, it } from "vitest";
import { untranslatedStrings } from "../../../scripts/clientCopy";
import { INTAKE_COPY } from "../components/IntakeFormFlow";
import { STEP_COPY } from "./stepTracker";
import { REFERRAL_STATUS_COPY } from "../../../shared/referralStatus";
import { DV_HOTLINE_COPY } from "../../../shared/sensitiveLocations";
import { FLOW_COPY } from "./flowCopy";
import { DIRECTORY_COPY } from "../components/ClientDirectory";
import { PROFILE_COPY } from "../components/ClientProfile";

// Brief (c)8: full Spanish for IntakeFormFlow and every client string on the public path.
const ROOT = path.resolve(__dirname, "../../..");

/** Brand names, an example address, and labels only signed-in staff see. */
const ALLOWED = new Set(["ZipShift", "AOR", "GreenBook", "email@example.com", "Super administrator", "Admin profile", "Switch workspace", "Role portal", "Portal", "Admin workspace", "Admin", "Website operations", "Website", "Workspaces", "Client view"]);

const FULLY_TRANSLATED = [
  "client/src/pages/Home.tsx",
  "client/src/components/IntakeFormFlow.tsx",
  "client/src/components/ReferralStatusCheck.tsx",
  "client/src/components/StepTracker.tsx",
  "client/src/components/DvHotlineCard.tsx",
  "client/src/components/InstallPrompt.tsx",
  "client/src/components/OfflineBanner.tsx",
  "client/src/components/EmergencyResourceDirectory.tsx",
  "client/src/components/GuidedAccess.tsx",
  "client/src/components/ClientQuickGuideModal.tsx",
  "client/src/components/ReferralDestinationFlow.tsx",
  "client/src/components/ClientDirectory.tsx",
  "client/src/components/flow/FlowChrome.tsx",
  "client/src/components/NotificationCenter.tsx",
  "client/src/components/ReferralHistory.tsx",
];

/**
 * Screens behind sign-in or the directory views not yet translated. The count may only go down;
 * lower it here when a file gets Spanish. (Listed as remaining work in the PR.)
 */
const REMAINING_BASELINE: Record<string, number> = {
  "client/src/components/CountyResourceDirectory.tsx": 18,
  "client/src/components/ClientProfile.tsx": 5,
  // The one hit is the verified-dot marker HTML handed to Leaflet, not copy.
  "client/src/components/ZipShiftMap.tsx": 1,
};

function keyShape(value: unknown, prefix = ""): string[] {
  if (!value || typeof value !== "object") return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => keyShape(child, prefix ? `${prefix}.${key}` : key)).sort();
}

describe("Spanish coverage", () => {
  it.each(FULLY_TRANSLATED)("%s has no English-only client strings", (file) => {
    const leftovers = untranslatedStrings(path.join(ROOT, file)).filter((hit) => !ALLOWED.has(hit.text));
    expect(leftovers, leftovers.map((hit) => `${file}:${hit.line} ${hit.text}`).join("\n")).toEqual([]);
  });

  it("does not add English-only strings to screens that still need translating", () => {
    for (const [file, max] of Object.entries(REMAINING_BASELINE)) {
      expect(untranslatedStrings(path.join(ROOT, file)).length, file).toBeLessThanOrEqual(max);
    }
  });

  it("every copy table has the same keys in English and Spanish, with no empty Spanish values", () => {
    for (const [name, table] of Object.entries({ INTAKE_COPY, STEP_COPY, REFERRAL_STATUS_COPY, DV_HOTLINE_COPY, FLOW_COPY, DIRECTORY_COPY, PROFILE_COPY })) {
      expect(keyShape(table.es), name).toEqual(keyShape(table.en));
      const flat = JSON.stringify(table.es);
      expect(flat, name).not.toMatch(/""/);
    }
  });

  it("client sign-in with Google and Microsoft has Spanish for every button and error", () => {
    expect(Object.keys(PROFILE_COPY.es.oauthErrors).sort()).toEqual(Object.keys(PROFILE_COPY.en.oauthErrors).sort());
    for (const [key, value] of Object.entries(PROFILE_COPY.en.oauthErrors)) expect((PROFILE_COPY.es.oauthErrors as Record<string, string>)[key], key).not.toBe(value);
    expect(PROFILE_COPY.es.continueWith.google).toBe("Continuar con Google");
    expect(PROFILE_COPY.es.continueWith.microsoft).toBe("Continuar con Microsoft");
  });

  it("the intake flow's Spanish differs from its English (no copy left untranslated)", () => {
    const same = Object.entries(INTAKE_COPY.en).filter(([key, value]) => typeof value === "string" && value === (INTAKE_COPY.es as Record<string, unknown>)[key] && !/^\W*$/.test(value));
    expect(same.map(([key]) => key)).toEqual([]);
  });
});
