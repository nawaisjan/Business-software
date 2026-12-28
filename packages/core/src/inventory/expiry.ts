/**
 * Expiry dates as printed on packs: a month ("EXP 08/27"). Kept as the last day of that month
 * (midnight UTC), so stock is good until the month ends. Pure: screens use it too.
 */

/** "08/27", "8/2027", "08-27" → the last day of that month; null for an empty box; undefined when it can't be read. */
export function parseExpiry(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const match = /^(\d{1,2})\s*[/\-.]\s*(\d{2}|\d{4})$/.exec(trimmed);
  if (!match) return undefined;
  const month = Number(match[1]);
  const year = match[2]!.length === 2 ? 2000 + Number(match[2]) : Number(match[2]);
  if (month < 1 || month > 12 || year < 2000 || year > 2099) return undefined;
  return Date.UTC(year, month, 0);
}

/** The month of an expiry date, as typed: "08/2027". */
export function formatExpiry(expiresOn: number): string {
  const date = new Date(expiresOn);
  return `${String(date.getUTCMonth() + 1).padStart(2, "0")}/${date.getUTCFullYear()}`;
}

const DAY = 24 * 60 * 60 * 1000;
/** Stock expiring within this many days is shown as "Expires soon". */
export const EXPIRY_WARNING_DAYS = 90;

/** How far ahead the expiry report looks: expired only, or expiring within 30, 60 or 90 days. */
export const EXPIRY_WINDOWS = ["expired", "30", "60", "90"] as const;
export type ExpiryWindow = (typeof EXPIRY_WINDOWS)[number];

/** Where an expiry date stands at `at` (now()): good through its whole last day. null when there is none. */
export function expiryState(expiresOn: number | null, at: number): "expired" | "soon" | "ok" | null {
  if (expiresOn == null) return null;
  const endsAt = expiresOn + DAY;
  if (at >= endsAt) return "expired";
  return at + EXPIRY_WARNING_DAYS * DAY >= endsAt ? "soon" : "ok";
}
