import { randomInt } from "node:crypto";

/** No 0/O, 1/I/L: a code read aloud, printed or typed from a phone screen can't be misread. */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

const grouped = (chars: string) => chars.match(/.{1,4}/g)!.join("-");

/** A random code of `length` characters, shown in groups of four (XXXX-XXXX…). */
export function newCode(length: number): string {
  return grouped(Array.from({ length }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join(""));
}

/** A code as typed (any case, spaces or dashes) → its canonical form, or null if it can't be one of ours. */
export function normalizeCode(input: unknown, length: number): string | null {
  const chars = String(input ?? "")
    .toUpperCase()
    .replace(/[\s-]/g, "");
  if (chars.length !== length || [...chars].some((c) => !CODE_ALPHABET.includes(c))) return null;
  return grouped(chars);
}
