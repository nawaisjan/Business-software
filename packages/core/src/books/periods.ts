/**
 * Report periods in the shop's local time (pure, for the screens; plans/research/accounting.md
 * step 5). A range is { start, end } with `end` exclusive, like the other reports' date ranges.
 */
export interface Range {
  start: number;
  end: number;
}

export type ColumnsMode = "single" | "previous" | "lastYear" | "months" | "years";

/** Most columns a report shows (the books functions refuse more). */
export const MAX_REPORT_COLUMNS = 24;

const monthStart = (year: number, month: number) => new Date(year, month, 1).getTime();
const addMonths = (t: number, n: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth() + n, d.getDate()).getTime();
};
const isMonthStart = (t: number) => {
  const d = new Date(t);
  return d.getDate() === 1 && d.getHours() === 0 && d.getMinutes() === 0;
};
const monthsBetween = (a: number, b: number) => {
  const x = new Date(a);
  const y = new Date(b);
  return (y.getFullYear() - x.getFullYear()) * 12 + y.getMonth() - x.getMonth();
};
const dayStart = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
const addDays = (t: number, n: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
};

/** Start of the financial year that `t` falls in (`startMonth` 1–12; Pakistan's is 7, July). */
export function financialYearStart(t: number, startMonth: number): number {
  const d = new Date(t);
  const year = d.getMonth() + 1 >= startMonth ? d.getFullYear() : d.getFullYear() - 1;
  return monthStart(year, startMonth - 1);
}

/** The quick picks every report and list offers. Weeks start on Monday. */
export const PERIOD_PRESETS = [
  "today",
  "yesterday",
  "thisWeek",
  "lastWeek",
  "thisMonth",
  "lastMonth",
  "thisQuarter",
  "thisYear",
  "lastYear",
] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

export function presetRange(preset: PeriodPreset, now: number, fyStartMonth: number): Range {
  const d = new Date(now);
  const thisMonth = monthStart(d.getFullYear(), d.getMonth());
  const fy = financialYearStart(now, fyStartMonth);
  const today = dayStart(now);
  const monday = addDays(today, -((new Date(today).getDay() + 6) % 7));
  switch (preset) {
    case "today":
      return { start: today, end: addDays(today, 1) };
    case "yesterday":
      return { start: addDays(today, -1), end: today };
    case "thisWeek":
      return { start: monday, end: addDays(monday, 7) };
    case "lastWeek":
      return { start: addDays(monday, -7), end: monday };
    case "thisMonth":
      return { start: thisMonth, end: addMonths(thisMonth, 1) };
    case "lastMonth":
      return { start: addMonths(thisMonth, -1), end: thisMonth };
    case "thisQuarter": {
      // Quarters of the financial year (July–September, …).
      const start = addMonths(fy, Math.floor(monthsBetween(fy, thisMonth) / 3) * 3);
      return { start, end: addMonths(start, 3) };
    }
    case "thisYear":
      return { start: fy, end: addMonths(fy, 12) };
    case "lastYear":
      return { start: addMonths(fy, -12), end: fy };
  }
}

/** The period to compare with: just before (same number of months when it's whole months, else days), or a year earlier. */
export function comparisonRange(range: Range, mode: "previous" | "lastYear"): Range {
  if (mode === "lastYear") return { start: addMonths(range.start, -12), end: addMonths(range.end, -12) };
  if (isMonthStart(range.start) && isMonthStart(range.end)) {
    const months = monthsBetween(range.start, range.end);
    return { start: addMonths(range.start, -months), end: range.start };
  }
  return { start: range.start - (range.end - range.start), end: range.start };
}

/** Each month (or financial year) the range touches, cut to the range; at most MAX_REPORT_COLUMNS. */
export function splitRange(range: Range, by: "months" | "years", fyStartMonth: number): Range[] {
  const out: Range[] = [];
  let start =
    by === "months"
      ? monthStart(new Date(range.start).getFullYear(), new Date(range.start).getMonth())
      : financialYearStart(range.start, fyStartMonth);
  while (start < range.end && out.length < MAX_REPORT_COLUMNS) {
    const next = addMonths(start, by === "months" ? 1 : 12);
    out.push({ start: Math.max(start, range.start), end: Math.min(next, range.end) });
    start = next;
  }
  return out;
}

/** The columns a period report shows for a range and a columns choice, oldest first except "compare" (current first). */
export function reportColumns(range: Range, mode: ColumnsMode, fyStartMonth: number): Range[] {
  switch (mode) {
    case "single":
      return [range];
    case "previous":
    case "lastYear":
      return [range, comparisonRange(range, mode)];
    default:
      return splitRange(range, mode, fyStartMonth);
  }
}

/** Change from `before` to `now` as a whole percent; null when there's nothing to compare with. */
export function percentChange(now: number, before: number): number | null {
  if (before === 0) return null;
  return Math.round(((now - before) / Math.abs(before)) * 100);
}

/** Home's period picker (plans/research/home-dashboard.md). */
export const HOME_PERIODS = ["today", "week", "month", "year"] as const;
export type HomePeriod = (typeof HOME_PERIODS)[number];

/**
 * Home's figures for a choice: the period so far, the one before up to the same point (a fair
 * comparison: today until now against yesterday until the same time), and the chart's bars
 * (days; months for the year), each cut at now. Weeks start on Monday.
 */
export function homeRanges(
  choice: HomePeriod,
  now: number,
  fyStartMonth: number,
): { current: Range; previous: Range; bars: Range[]; barsBy: "day" | "month" } {
  const today = dayStart(now);
  const end = now + 1;
  let start: number;
  let previousStart: number;
  switch (choice) {
    case "today":
      start = today;
      previousStart = addDays(today, -1);
      break;
    case "week":
      start = presetRange("thisWeek", now, fyStartMonth).start;
      previousStart = addDays(start, -7);
      break;
    case "month":
      start = presetRange("thisMonth", now, fyStartMonth).start;
      previousStart = addMonths(start, -1);
      break;
    case "year":
      start = financialYearStart(now, fyStartMonth);
      previousStart = addMonths(start, -12);
      break;
  }
  const current = { start, end };
  // The same time into the period before, never past its end.
  const previous = { start: previousStart, end: Math.min(previousStart + (end - start), start) };
  if (choice === "year") return { current, previous, bars: splitRange(current, "months", fyStartMonth), barsBy: "month" };
  const bars: Range[] = [];
  // Today shows the week up to it, for context.
  for (let day = choice === "today" ? addDays(today, -6) : start; day < end; day = addDays(day, 1))
    bars.push({ start: day, end: Math.min(addDays(day, 1), end) });
  return { current, previous, bars, barsBy: "day" };
}

/**
 * A chart's bars for any range (an item's sales): one per day up to two months, else one per
 * month for at most the last 12 months; never past now, and never before `from` (the first sale),
 * so "All time" doesn't draw empty years.
 */
export function chartBars(range: Range, now: number, from = range.start): { bars: Range[]; barsBy: "day" | "month" } {
  const end = Math.min(range.end, now + 1);
  const start = Math.max(range.start, from);
  if (start >= end) return { bars: [], barsBy: "day" };
  if (end - range.start <= 62 * 86_400_000) {
    const bars: Range[] = [];
    for (let day = dayStart(range.start); day < end; day = addDays(day, 1))
      bars.push({ start: Math.max(day, range.start), end: Math.min(addDays(day, 1), end) });
    return { bars, barsBy: "day" };
  }
  const last = new Date(end - 1);
  const yearAgo = addMonths(monthStart(last.getFullYear(), last.getMonth()), -11);
  return { bars: splitRange({ start: Math.max(start, yearAgo), end }, "months", 1), barsBy: "month" };
}
