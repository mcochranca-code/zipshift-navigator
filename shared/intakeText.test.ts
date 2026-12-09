import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { INTAKE_SITUATION_MAX, intakeTextMessage, validateIntakeText } from "./intakeText";

describe("intake free-text guard (brief (e)5)", () => {
  it("keeps clean text and stores no placeholder name", () => {
    expect(validateIntakeText({ name: "  ", situation: "Need food this week" })).toEqual({ ok: true, value: { name: null, phone: null, situation: "Need food this week" } });
    expect(validateIntakeText({ name: "Ana", phone: "(209) 555-0100" })).toEqual({ ok: true, value: { name: "Ana", phone: "2095550100", situation: null } });
  });

  it("refuses identifiers and over-long text", () => {
    expect(validateIntakeText({ situation: "my number is 209 555 0100" })).toMatchObject({ ok: false, error: { field: "situation", code: "identifier" } });
    expect(validateIntakeText({ situation: "SSN 123-45-6789" })).toMatchObject({ ok: false, error: { field: "situation", code: "identifier" } });
    expect(validateIntakeText({ situation: "a".repeat(INTAKE_SITUATION_MAX + 1) })).toMatchObject({ ok: false, error: { code: "too_long" } });
    expect(validateIntakeText({ name: "me@example.test" })).toMatchObject({ ok: false, error: { field: "name" } });
    expect(validateIntakeText({ phone: "555" })).toMatchObject({ ok: false, error: { field: "phone", code: "invalid" } });
    expect(validateIntakeText({ situation: 42 })).toMatchObject({ ok: false, error: { code: "type" } });
  });

  it("explains each refusal in English and Spanish", () => {
    const error = { field: "situation", code: "identifier" } as const;
    expect(intakeTextMessage(error, "en")).toMatch(/phone numbers/);
    expect(intakeTextMessage(error, "es")).toMatch(/teléfonos/);
  });

  it("the client sends no placeholder name", () => {
    const home = readFileSync(new URL("../client/src/pages/Home.tsx", import.meta.url), "utf8");
    expect(home).not.toMatch(/\|\|\s*"ZipShift client"/);
  });
});
