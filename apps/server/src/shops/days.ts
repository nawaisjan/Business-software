/**
 * Calendar days as "YYYY-MM-DD" in Pakistan (UTC+5, no summer time), wherever the server is: a
 * shop's trial and paid time end at its own midnight.
 */
const PAKISTAN_MS = 5 * 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

const utc = (day: string) => Date.parse(`${day}T00:00:00Z`);
const format = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const dayOf = (at: number): string => format(at + PAKISTAN_MS);
/** When a day starts in Pakistan (ms). */
export const startOfDay = (day: string): number => utc(day) - PAKISTAN_MS;
export const addDays = (day: string, days: number): string => format(utc(day) + days * DAY_MS);
export const daysBetween = (from: string, to: string): number => Math.round((utc(to) - utc(from)) / DAY_MS);

/**
 * The last day of `months` months starting on `from`: 5 Jan + 1 month ends 4 Feb. A start the
 * month doesn't have (31 Jan) ends on its last day (28 Feb), so a shop never loses days.
 */
export function lastDayOfMonths(from: string, months: number): string {
  const [year, month, date] = from.split("-").map(Number) as [number, number, number];
  const lastOfMonth = new Date(Date.UTC(year, month - 1 + months + 1, 0));
  if (date > lastOfMonth.getUTCDate()) return format(lastOfMonth.getTime());
  return addDays(format(Date.UTC(year, month - 1 + months, date)), -1);
}
