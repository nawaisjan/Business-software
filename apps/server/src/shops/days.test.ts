import { describe, expect, it } from "vitest";
import { addDays, dayOf, daysBetween, lastDayOfMonths, startOfDay } from "./days";

describe("days in Pakistan", () => {
  it("changes at midnight in Pakistan, not in UTC", () => {
    expect(dayOf(Date.parse("2026-12-20T18:59:59Z"))).toBe("2026-12-20");
    expect(dayOf(Date.parse("2026-12-20T19:00:00Z"))).toBe("2026-12-21");
    expect(new Date(startOfDay("2026-12-21")).toISOString()).toBe("2026-12-20T19:00:00.000Z");
  });

  it("adds and counts days across months and years", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(daysBetween("2027-01-02", "2026-12-30")).toBe(-3);
  });

  it.each([
    ["2027-01-05", 1, "2027-02-04"],
    ["2027-01-01", 1, "2027-01-31"],
    ["2027-01-31", 1, "2027-02-28"],
    ["2028-01-30", 1, "2028-02-29"],
    ["2027-03-31", 1, "2027-04-30"],
    ["2026-12-15", 12, "2027-12-14"],
  ])("%s for %i month(s) ends %s", (from, months, to) => expect(lastDayOfMonths(from, months)).toBe(to));
});
