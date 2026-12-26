import { describe, expect, it } from "vitest";
import { REDACTED, redactPersonalDetails } from "./redact";
import { LISTING_REPORT_NOTE_MAX, sanitizeListingReportNote } from "./directory";

describe("redactPersonalDetails", () => {
  it("removes emails, SSNs, card-like numbers and dates of birth", () => {
    const text = redactPersonalDetails("me@example.com ssn 123-45-6789 card 4111 1111 1111 1111 dob 04/05/1990", { maxLength: 500 });
    expect(text).toBe(`${REDACTED} ssn ${REDACTED} card ${REDACTED} dob ${REDACTED}`);
  });

  it("removes phone numbers unless asked to keep them", () => {
    expect(redactPersonalDetails("call (209) 555-0100", { maxLength: 100 })).toBe(`call ${REDACTED}`);
    expect(redactPersonalDetails("call (209) 555-0100", { maxLength: 100, keepPhoneNumbers: true })).toBe("call (209) 555-0100");
  });

  it("trims, collapses whitespace and control characters, caps length, and ignores non-strings", () => {
    expect(redactPersonalDetails("  a\n\tb\u0000c  ", { maxLength: 100 })).toBe("a b c");
    expect(redactPersonalDetails("x".repeat(50), { maxLength: 10 })).toHaveLength(10);
    expect(redactPersonalDetails(42, { maxLength: 10 })).toBe("");
  });
});

describe("listing report notes", () => {
  it("keep a corrected phone only on wrong-phone reports and stay within the cap", () => {
    expect(sanitizeListingReportNote("New number 209-555-0100", "phone")).toBe("New number 209-555-0100");
    expect(sanitizeListingReportNote("Call me 209-555-0100", "hours")).toBe(`Call me ${REDACTED}`);
    expect(sanitizeListingReportNote("y".repeat(1000), "other").length).toBe(LISTING_REPORT_NOTE_MAX);
  });
});
