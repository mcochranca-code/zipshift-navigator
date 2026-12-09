import { afterEach, describe, expect, it } from "vitest";
import { base32Decode, base32Encode, decryptSecret, encryptSecret, generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, isMfaConfigured, otpauthUri, totpCode, verifyTotp } from "./mfa";

// RFC 6238 appendix B, SHA-1 seed "12345678901234567890" (6-digit truncation of the 8-digit vectors).
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890", "ascii"));

describe("TOTP", () => {
  const saved = process.env.MFA_ENCRYPTION_KEY;
  afterEach(() => { if (saved === undefined) delete process.env.MFA_ENCRYPTION_KEY; else process.env.MFA_ENCRYPTION_KEY = saved; });

  it("round-trips base32", () => {
    expect(RFC_SECRET).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode(RFC_SECRET).toString("ascii")).toBe("12345678901234567890");
  });

  it("matches the RFC 6238 test vectors", () => {
    expect(totpCode(RFC_SECRET, Math.floor(59 / 30))).toBe("287082");
    expect(totpCode(RFC_SECRET, Math.floor(1111111109 / 30))).toBe("081804");
    expect(totpCode(RFC_SECRET, Math.floor(1234567890 / 30))).toBe("005924");
    expect(totpCode(RFC_SECRET, Math.floor(2000000000 / 30))).toBe("279037");
  });

  it("accepts one step of clock drift and refuses replays and junk", () => {
    const at = 1111111109 * 1000;
    const step = Math.floor(1111111109 / 30);
    expect(verifyTotp(RFC_SECRET, "081804", at)).toBe(step);
    expect(verifyTotp(RFC_SECRET, "081804", at + 30_000)).toBe(step);
    expect(verifyTotp(RFC_SECRET, "081804", at + 90_000)).toBeNull();
    expect(verifyTotp(RFC_SECRET, "081804", at, step)).toBeNull();
    expect(verifyTotp(RFC_SECRET, "12345", at)).toBeNull();
    expect(verifyTotp(RFC_SECRET, 81804, at)).toBeNull();
  });

  it("encrypts secrets at rest and fails closed without MFA_ENCRYPTION_KEY", () => {
    delete process.env.MFA_ENCRYPTION_KEY;
    expect(isMfaConfigured()).toBe(false);
    expect(() => encryptSecret("ABC")).toThrow(/MFA_ENCRYPTION_KEY/);
    process.env.MFA_ENCRYPTION_KEY = "test-mfa-key-0123456789-0123456789-abcdef";
    const secret = generateTotpSecret();
    const sealed = encryptSecret(secret);
    expect(sealed).not.toContain(secret);
    expect(decryptSecret(sealed)).toBe(secret);
    process.env.MFA_ENCRYPTION_KEY = "a-different-key-0123456789-0123456789-xyz";
    expect(() => decryptSecret(sealed)).toThrow();
  });

  it("issues ten distinct recovery codes and matches them loosely", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    expect(hashRecoveryCode(codes[0])).toBe(hashRecoveryCode(` ${codes[0].toUpperCase().replaceAll("-", "")} `));
  });

  it("builds an authenticator URI without leaking anything but the secret", () => {
    expect(otpauthUri("ABC", "a@b.test")).toBe("otpauth://totp/ZipShift%3Aa%40b.test?secret=ABC&issuer=ZipShift&algorithm=SHA1&digits=6&period=30");
  });
});
