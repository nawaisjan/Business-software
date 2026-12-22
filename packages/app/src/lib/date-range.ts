import { now } from "@business-suite/types";

export interface DateRange {
  start: number;
  end: number; // exclusive
}

/** Every report defaults to this — brief §4.7. */
export function getThisMonthRange(): DateRange {
  const today = new Date(now());
  const start = new Date(today.getFullYear(), today.getMonth(), 1).getTime();
  const end = new Date(today.getFullYear(), today.getMonth() + 1, 1).getTime();
  return { start, end };
}

export function dateInputValue(timestamp: number): string {
  const d = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Parses a native date input ("YYYY-MM-DD"). Returns null for "" (cleared field) or garbage. */
function parseDateParts(value: string): [number, number, number] | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function parseDateInputStart(value: string): number | null {
  const parts = parseDateParts(value);
  return parts ? new Date(parts[0], parts[1] - 1, parts[2]).getTime() : null;
}

/** End-of-day, exclusive upper bound for the "to" date input. */
export function parseDateInputEnd(value: string): number | null {
  const parts = parseDateParts(value);
  return parts ? new Date(parts[0], parts[1] - 1, parts[2] + 1).getTime() : null;
}

/**
 * New range after the "from" input changes. A cleared/invalid input keeps the old start
 * (never NaN); a start on/after the end pulls the end to the end of that same day.
 */
export function withRangeStart<R extends DateRange>(range: R, inputValue: string): R {
  const start = parseDateInputStart(inputValue);
  if (start == null) return range;
  return { ...range, start, end: start >= range.end ? start + DAY_MS : range.end };
}

/** New range after the "to" input changes; mirror of withRangeStart. */
export function withRangeEnd<R extends DateRange>(range: R, inputValue: string): R {
  const end = parseDateInputEnd(inputValue);
  if (end == null) return range;
  return { ...range, end, start: end <= range.start ? end - DAY_MS : range.start };
}

export function formatDateLabel(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

/** A day kept as "YYYY-MM-DD". */
export const dayLabel = (day: string) => formatDateLabel(parseDateInputStart(day) ?? NaN);

export function formatDateTimeLabel(timestamp: number): string {
  return new Date(timestamp).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** The time alone for today, with its date for any other day. */
export const formatLastTime = (timestamp: number, today = new Date(now())): string =>
  new Date(timestamp).toDateString() === today.toDateString() ? formatTimeLabel(timestamp) : formatDateTimeLabel(timestamp);

export function formatTimeLabel(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}
