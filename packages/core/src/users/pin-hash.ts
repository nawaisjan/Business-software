import { scryptSync, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * scrypt (Node's built-in, no extra native dependency) rather than bcrypt — this repo
 * already fought through one native-module ABI saga (better-sqlite3) and doesn't need
 * a second. The threat model here is a shared shop terminal, not an internet-facing
 * login, so a built-in KDF is a reasonable, deliberate choice, not a corner cut.
 */
export function hashPin(pin: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(pin, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPin(pin: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = scryptSync(pin, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}
