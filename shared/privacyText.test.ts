import { describe, expect, it } from "vitest";
import { containsLikelyIdentifier, findLikelyIdentifiers } from "./privacyText";

describe("no free-text identifiers", () => {
  it("flags phone numbers, emails, SSNs, birth dates and ID numbers", () => {
    expect(findLikelyIdentifiers("call me at (209) 555-0100")).toContain("phone");
    expect(findLikelyIdentifiers("209.555.0100")).toContain("phone");
    expect(findLikelyIdentifiers("me@example.org")).toContain("email");
    expect(findLikelyIdentifiers("ssn 123-45-6789")).toContain("ssn");
    expect(findLikelyIdentifiers("born 3/14/1990")).toContain("date_of_birth");
    expect(findLikelyIdentifiers("DOB in my file")).toContain("date_of_birth");
    expect(findLikelyIdentifiers("license D1234567")).toContain("id_number");
  });

  it("lets ordinary access notes through", () => {
    expect(containsLikelyIdentifier("They were closed at 2pm and said come back Monday")).toBe(false);
    expect(containsLikelyIdentifier("Bus 25 never came; waited 40 minutes")).toBe(false);
    expect(containsLikelyIdentifier("")).toBe(false);
  });
});
