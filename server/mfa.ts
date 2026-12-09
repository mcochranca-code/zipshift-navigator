import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * TOTP (RFC 6238: HMAC-SHA1, 30-second steps, 6 digits) plus recovery codes
 * for required staff MFA. Secrets are AES-256-GCM encrypted at rest with a key
 * derived from MFA_ENCRYPTION_KEY. Without that key, enrollment and
 * verification are refused (fail closed), so staff routes stay locked.
 */

export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
export const TOTP_WINDOW = 1; // accept one step either side for clock drift
export const RECOVERY_CODE_COUNT = 10;
export const MFA_ISSUER = "ZipShift";
export const MFA_KEY_UNAVAILABLE_MESSAGE = "Two-step sign-in is not configured on this deployment. An administrator must set MFA_ENCRYPTION_KEY.";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buffer: Buffer) {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of Array.from(buffer)) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32[(value << (5 - bits)) & 31];
  return output;
}

export function base32Decode(input: string) {
  const clean = input.replace(/[\s=-]/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const character of clean) {
    const index = BASE32.indexOf(character);
    if (index === -1) throw new Error("Invalid base32 secret.");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** A fresh 160-bit TOTP secret, base32 encoded. */
export function generateTotpSecret() {
  return base32Encode(randomBytes(20));
}

export function totpStep(timeMs: number) {
  return Math.floor(timeMs / 1000 / TOTP_STEP_SECONDS);
}

/** The 6-digit code for a base32 secret at a given step. */
export function totpCode(secret: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3];
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}

/**
 * Returns the matched step when `code` is valid within the drift window and newer
 * than `lastUsedStep` (so a code cannot be replayed), otherwise null.
 */
export function verifyTotp(secret: string, code: unknown, timeMs: number, lastUsedStep: number | null = null): number | null {
  if (typeof code !== "string") return null;
  const normalized = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(normalized)) return null;
  const current = totpStep(timeMs);
  for (let delta = -TOTP_WINDOW; delta <= TOTP_WINDOW; delta += 1) {
    const step = current + delta;
    if (lastUsedStep !== null && step <= lastUsedStep) continue;
    const expected = Buffer.from(totpCode(secret, step));
    if (timingSafeEqual(expected, Buffer.from(normalized))) return step;
  }
  return null;
}

export function otpauthUri(secret: string, accountName: string) {
  const label = encodeURIComponent(`${MFA_ISSUER}:${accountName}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(MFA_ISSUER)}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_STEP_SECONDS}`;
}

function encryptionKey(): Buffer | null {
  const raw = process.env.MFA_ENCRYPTION_KEY || "";
  if (raw.length < 32) return null;
  return createHash("sha256").update(`zipshift-mfa-v1:${raw}`).digest();
}

export function isMfaConfigured() {
  return encryptionKey() !== null;
}

/** AES-256-GCM: "v1.<iv>.<tag>.<ciphertext>", base64url parts. */
export function encryptSecret(secret: string) {
  const key = encryptionKey();
  if (!key) throw new Error(MFA_KEY_UNAVAILABLE_MESSAGE);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function decryptSecret(payload: string) {
  const key = encryptionKey();
  if (!key) throw new Error(MFA_KEY_UNAVAILABLE_MESSAGE);
  const [version, iv, tag, ciphertext] = payload.split(".");
  if (version !== "v1" || !iv || !tag || !ciphertext) throw new Error("Unreadable MFA secret.");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
}

/** Ten human-friendly single-use codes, e.g. "k7m2-9xqp-4d". */
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT) {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from({ length: count }, () => {
    const bytes = randomBytes(10);
    const chars = Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
    return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 10)}`;
  });
}

export function normalizeRecoveryCode(code: unknown) {
  return typeof code === "string" ? code.trim().toLowerCase().replace(/[^a-z0-9]/g, "") : "";
}

export function hashRecoveryCode(code: string) {
  return createHash("sha256").update(`zipshift-recovery-v1:${normalizeRecoveryCode(code)}`).digest("hex");
}

/** SHA-256 of an opaque token (invites, MFA challenges); raw tokens are never stored. */
export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function newOpaqueToken() {
  return randomBytes(32).toString("base64url");
}
