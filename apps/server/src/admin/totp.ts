import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { fromBase32, toBase32 } from "@business-suite/core";

/** The 6-digit codes of an authenticator app (RFC 6238: SHA-1, 30 seconds), as every phone app makes them. */
const STEP_MS = 30_000;

/** A new secret: 20 random bytes, in base32 as the apps take it. */
export const newTotpSecret = (): string => toBase32(randomBytes(20));

export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", fromBase32(secret)!).update(counter).digest();
  const offset = digest[digest.length - 1]! & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

export const totpStep = (at: number) => Math.floor(at / STEP_MS);

/**
 * The step `code` is right for: now, or one either side (a phone's clock may be a little off), and
 * later than `lastStep`, so a code seen over a shoulder can't be used again. Null when it is wrong.
 */
export function checkTotp(secret: string, code: string, lastStep: number, now: number): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  for (const step of [-1, 0, 1].map((n) => totpStep(now) + n)) {
    if (step > lastStep && timingSafeEqual(Buffer.from(totpCode(secret, step)), Buffer.from(code))) return step;
  }
  return null;
}

/** What the phone app reads from the QR code. */
export const authenticatorUrl = (secret: string, email: string) =>
  `otpauth://totp/${encodeURIComponent(`Business Suite Admin:${email}`)}?secret=${secret}&issuer=${encodeURIComponent("Business Suite Admin")}`;
