import { describe, expect, it } from "vitest";
import { movedPrice } from "./move-price";

describe("movedPrice", () => {
  it("adds rupees or a percent", () => {
    expect(movedPrice(28_000, 10, "rs", 0)).toBe(29_000);
    expect(movedPrice(28_000, 5, "pct", 0)).toBe(29_400);
    expect(movedPrice(28_000, -10, "pct", 0)).toBe(25_200);
  });
  it("rounds to the nearest Re 1, Rs 5 or Rs 10", () => {
    expect(movedPrice(28_000, 3, "pct", 1)).toBe(28_800); // 288.40 → 288
    expect(movedPrice(28_000, 3, "pct", 5)).toBe(29_000); // 288.40 → 290
    expect(movedPrice(28_000, 3, "pct", 10)).toBe(29_000);
    expect(movedPrice(12_345, 0, "pct", 0)).toBe(12_345);
  });
  it("never goes below zero", () => {
    expect(movedPrice(5_000, -100, "rs", 0)).toBe(0);
    expect(movedPrice(5_000, -150, "pct", 1)).toBe(0);
  });
});
