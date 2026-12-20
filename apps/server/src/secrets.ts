import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/** Reads a 32-byte secret from the environment; anything else is refused at startup, never used weakly. */
export function parseSecret(name: string, secret: string): Buffer {
  const value = secret.trim();
  const bytes = /^[0-9a-f]{64}$/i.test(value) ? Buffer.from(value, "hex") : Buffer.from(value, "base64");
  if (bytes.length !== 32) throw new Error(`${name} must be 32 bytes (64 hex characters, or base64).`);
  return bytes;
}

/** AES-256-GCM. `boundTo` (whose secret, what for) is checked on opening, so a value copied to another row won't open. */
export function seal(secret: Buffer, boundTo: string, text: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret, iv);
  cipher.setAAD(Buffer.from(boundTo));
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64")).join(".");
}

/** The sealed text; throws when it was changed, or sealed with another secret or for something else. */
export function unseal(secret: Buffer, boundTo: string, stored: string): string {
  const [iv, tag, data] = stored.split(".").map((part) => Buffer.from(part, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", secret, iv!, { authTagLength: 16 });
  decipher.setAAD(Buffer.from(boundTo));
  decipher.setAuthTag(tag!);
  return Buffer.concat([decipher.update(data!), decipher.final()]).toString("utf8");
}
