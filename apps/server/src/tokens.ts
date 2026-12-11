import { createHash, randomBytes } from "node:crypto";
import { newCode, normalizeCode } from "@business-suite/core";

/** A new bearer secret: 32 random bytes, URL-safe. Only its hash is ever stored. */
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

/** What the database keeps of a token or code (hex SHA-256). */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** A pairing code: 8 characters (~10^12 possibilities), shown as XXXX-XXXX. */
export const newPairingCode = () => newCode(8);

/** A pairing code as typed (any case, spaces or dashes) → its canonical form, or null. */
export const normalizePairingCode = (input: unknown) => normalizeCode(input, 8);
