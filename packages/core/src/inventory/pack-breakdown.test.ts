import { describe, it, expect } from "vitest";
import { packBreakdown } from "./pack-breakdown";

const packs = [
  { itemId: "tea", unitName: "Box", factor: 6 },
  { itemId: "tea", unitName: "Carton", factor: 12 },
  { itemId: "other", unitName: "Crate", factor: 24 },
];

describe("packBreakdown", () => {
  it("uses the item's biggest pack and the rest in its own unit", () => {
    expect(packBreakdown(40, "tea", "Piece", packs)).toBe("3 Carton 4 Piece");
    expect(packBreakdown(24, "tea", "Piece", packs)).toBe("2 Carton");
  });
  it("shows nothing below one pack, without packs, or for another item's packs", () => {
    expect(packBreakdown(11, "tea", "Piece", packs)).toBeNull();
    expect(packBreakdown(100, "rusk", "Piece", packs)).toBeNull();
  });
  it("works with a pack that holds parts (1 Thaan = 22.5 Gaz)", () => {
    const cloth = [{ itemId: "lawn", unitName: "Thaan", factor: 22.5 }];
    expect(packBreakdown(50, "lawn", "Gaz", cloth)).toBe("2 Thaan 5 Gaz");
    expect(packBreakdown(45, "lawn", "Gaz", cloth)).toBe("2 Thaan");
    // 3.3 / 1.1 is 2.9999999999999996 in plain JS maths: still 3 bags.
    expect(packBreakdown(3.3, "dal", "Kg", [{ itemId: "dal", unitName: "Bag", factor: 1.1 }])).toBe("3 Bag");
    expect(packBreakdown(3.4, "dal", "Kg", [{ itemId: "dal", unitName: "Bag", factor: 1.1 }])).toBe("3 Bag 0.1 Kg");
  });
  it("keeps the minus on negative stock and leaves out a missing unit name", () => {
    expect(packBreakdown(-25, "tea", "Piece", packs)).toBe("−2 Carton 1 Piece");
    expect(packBreakdown(13, "tea", null, packs)).toBe("1 Carton 1");
  });
});
