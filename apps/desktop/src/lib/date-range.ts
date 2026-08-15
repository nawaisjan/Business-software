export interface DateRange {
  start: number;
  end: number; // exclusive
}

/** Every report defaults to this — brief §4.7. */
export function getThisMonthRange(): DateRange {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
  return { start, end };
}

export function dateInputValue(timestamp: number): string {
  const d = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseDateInputStart(value: string): number {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y!, m! - 1, d!).getTime();
}

/** End-of-day, exclusive upper bound for the "to" date input. */
export function parseDateInputEnd(value: string): number {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y!, m! - 1, d! + 1).getTime();
}

export function formatDateLabel(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}
