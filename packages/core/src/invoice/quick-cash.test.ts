import { describe, it, expect } from "vitest";
import { quickCashAmounts } from "./quick-cash";

describe("quickCashAmounts", () => {
  it("offers the next round amounts above the bill, lowest first", () => {
    expect(quickCashAmounts(1260)).toEqual([1300, 1500, 2000, 5000]);
    expect(quickCashAmounts(35)).toEqual([50, 100, 500, 1000]);
  });

  it("never offers the exact amount (it has its own button) or anything below the bill", () => {
    expect(quickCashAmounts(1000)).toEqual([1050, 1100, 1500, 2000]);
    expect(quickCashAmounts(5000)).toEqual([5050, 5100, 5500, 6000]);
  });

  it("rounds a bill with paisa up, and offers nothing for an empty bill", () => {
    expect(quickCashAmounts(99.5)).toEqual([100, 500, 1000, 5000]);
    expect(quickCashAmounts(0)).toEqual([]);
    expect(quickCashAmounts(-10)).toEqual([]);
  });

  it("respects the limit", () => {
    expect(quickCashAmounts(1260, 2)).toEqual([1300, 1500]);
  });
});
