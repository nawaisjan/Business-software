import { describe, it, expect } from "vitest";
import {
  chartBars,
  comparisonRange,
  financialYearStart,
  homeRanges,
  percentChange,
  presetRange,
  reportColumns,
  splitRange,
} from "./periods";

const at = (y: number, m: number, d = 1) => new Date(y, m - 1, d).getTime();
const range = (a: number, b: number) => ({ start: a, end: b });

describe("report periods", () => {
  it("the financial year starts in its month (July by default), going back a year before it", () => {
    expect(financialYearStart(at(2026, 12, 5), 7)).toBe(at(2026, 7));
    expect(financialYearStart(at(2026, 6, 30), 7)).toBe(at(2025, 7));
    expect(financialYearStart(at(2026, 7, 1), 7)).toBe(at(2026, 7));
    expect(financialYearStart(at(2026, 3, 1), 1)).toBe(at(2026, 1));
  });

  it("quick picks: today, yesterday and weeks (Monday to Sunday), across a month and a year end", () => {
    const sat = at(2026, 12, 5) + 15 * 3_600_000; // Saturday 5 Dec 2026, 3 pm
    expect(presetRange("today", sat, 7)).toEqual(range(at(2026, 12, 5), at(2026, 12, 6)));
    expect(presetRange("yesterday", sat, 7)).toEqual(range(at(2026, 12, 4), at(2026, 12, 5)));
    expect(presetRange("thisWeek", sat, 7)).toEqual(range(at(2026, 11, 30), at(2026, 12, 7)));
    expect(presetRange("lastWeek", sat, 7)).toEqual(range(at(2026, 11, 23), at(2026, 11, 30)));
    // A Sunday still belongs to the week that began on Monday; 1 Jan's yesterday is last year.
    expect(presetRange("thisWeek", at(2026, 12, 6), 7)).toEqual(range(at(2026, 11, 30), at(2026, 12, 7)));
    expect(presetRange("yesterday", at(2027, 1, 1), 7)).toEqual(range(at(2026, 12, 31), at(2027, 1, 1)));
  });

  it("quick picks: this and last month, the financial quarter and year", () => {
    const now = at(2026, 12, 5);
    expect(presetRange("thisMonth", now, 7)).toEqual(range(at(2026, 12), at(2027, 1)));
    expect(presetRange("lastMonth", now, 7)).toEqual(range(at(2026, 11), at(2026, 12)));
    expect(presetRange("thisQuarter", now, 7)).toEqual(range(at(2026, 10), at(2027, 1)));
    expect(presetRange("thisYear", now, 7)).toEqual(range(at(2026, 7), at(2027, 7)));
    expect(presetRange("lastYear", now, 7)).toEqual(range(at(2025, 7), at(2026, 7)));
    expect(presetRange("lastMonth", at(2026, 1, 15), 7)).toEqual(range(at(2025, 12), at(2026, 1)));
  });

  it("compare: whole months go back by months (February after January's 31 days), other ranges by days, or a year", () => {
    expect(comparisonRange(range(at(2026, 3), at(2026, 4)), "previous")).toEqual(range(at(2026, 2), at(2026, 3)));
    expect(comparisonRange(range(at(2026, 7), at(2027, 7)), "previous")).toEqual(range(at(2025, 7), at(2026, 7)));
    expect(comparisonRange(range(at(2026, 3, 10), at(2026, 3, 17)), "previous")).toEqual(range(at(2026, 3, 3), at(2026, 3, 10)));
    expect(comparisonRange(range(at(2026, 3), at(2026, 4)), "lastYear")).toEqual(range(at(2025, 3), at(2025, 4)));
  });

  it("month by month and year by year, cut to the range and capped at 24 columns", () => {
    expect(splitRange(range(at(2026, 1, 15), at(2026, 3, 10)), "months", 7)).toEqual([
      range(at(2026, 1, 15), at(2026, 2)),
      range(at(2026, 2), at(2026, 3)),
      range(at(2026, 3), at(2026, 3, 10)),
    ]);
    expect(splitRange(range(at(2025, 1), at(2026, 12)), "years", 7)).toEqual([
      range(at(2025, 1), at(2025, 7)),
      range(at(2025, 7), at(2026, 7)),
      range(at(2026, 7), at(2026, 12)),
    ]);
    expect(splitRange(range(at(2020, 1), at(2026, 1)), "months", 7)).toHaveLength(24);
    expect(reportColumns(range(at(2026, 3), at(2026, 4)), "previous", 7)).toHaveLength(2);
  });

  it("percent change: rounded, against the size of the earlier figure; none from zero", () => {
    expect(percentChange(110, 100)).toBe(10);
    expect(percentChange(-50, -100)).toBe(50);
    expect(percentChange(5, 0)).toBeNull();
  });

  describe("Home's periods", () => {
    const H = 3_600_000;
    // Saturday 5 Dec 2026, 3 pm.
    const now = at(2026, 12, 5) + 15 * H;

    it("today: until now against yesterday until the same time, with the last 7 days as bars", () => {
      const r = homeRanges("today", now, 7);
      expect(r.current).toEqual(range(at(2026, 12, 5), now + 1));
      expect(r.previous).toEqual(range(at(2026, 12, 4), at(2026, 12, 4) + 15 * H + 1));
      expect(r.bars).toHaveLength(7);
      expect(r.bars[0]).toEqual(range(at(2026, 11, 29), at(2026, 11, 30)));
      expect(r.bars.at(-1)).toEqual(range(at(2026, 12, 5), now + 1));
      expect(r.barsBy).toBe("day");
    });

    it("week starts on Monday; month and year compare the same time into the period before", () => {
      const week = homeRanges("week", now, 7);
      expect(week.current.start).toBe(at(2026, 11, 30));
      expect(week.previous).toEqual(range(at(2026, 11, 23), at(2026, 11, 28) + 15 * H + 1));
      expect(week.bars).toHaveLength(6); // Monday to Saturday so far
      expect(homeRanges("week", at(2026, 11, 30) + H, 7).current.start).toBe(at(2026, 11, 30)); // a Monday is its own week
      expect(homeRanges("week", at(2026, 12, 6) + H, 7).current.start).toBe(at(2026, 11, 30)); // Sunday ends it

      const month = homeRanges("month", now, 7);
      expect(month.current.start).toBe(at(2026, 12, 1));
      expect(month.previous).toEqual(range(at(2026, 11, 1), at(2026, 11, 5) + 15 * H + 1));
      expect(month.bars).toHaveLength(5);

      const year = homeRanges("year", now, 7);
      expect(year.current.start).toBe(at(2026, 7, 1));
      expect(year.previous.start).toBe(at(2025, 7, 1));
      expect(year.bars.map((b) => b.start)).toEqual([7, 8, 9, 10, 11, 12].map((m) => at(2026, m)));
      expect(year.barsBy).toBe("month");
    });

    it("the period before never runs past its own end (31 March against a 28-day February)", () => {
      const r = homeRanges("month", at(2027, 3, 31) + 20 * H, 7);
      expect(r.previous).toEqual(range(at(2027, 2, 1), at(2027, 3, 1)));
    });
  });
});

describe("chartBars", () => {
  const d = (y: number, m: number, day = 1) => new Date(y, m, day).getTime();
  it("one bar per day for a month, cut at now", () => {
    const r = chartBars({ start: d(2026, 11), end: d(2027, 0) }, d(2026, 11, 10) + 5000);
    expect(r.barsBy).toBe("day");
    expect(r.bars).toHaveLength(10);
    expect(r.bars[0]).toEqual({ start: d(2026, 11), end: d(2026, 11, 2) });
    expect(r.bars[9]!.end).toBe(d(2026, 11, 10) + 5001);
  });
  it("months for long ranges, at most the last 12, from the first sale", () => {
    const now = d(2026, 11, 13);
    const all = chartBars({ start: 0, end: d(2027, 0) }, now);
    expect(all.barsBy).toBe("month");
    expect(all.bars).toHaveLength(12);
    expect(all.bars[0]!.start).toBe(d(2026, 0));
    const fromFirst = chartBars({ start: 0, end: d(2027, 0) }, now, d(2026, 9, 20));
    expect(fromFirst.bars.map((b) => b.start)).toEqual([d(2026, 9, 20), d(2026, 10), d(2026, 11)]);
  });
  it("nothing for a range in the future", () => {
    expect(chartBars({ start: d(2027, 0), end: d(2027, 1) }, d(2026, 11, 13)).bars).toEqual([]);
  });
});
