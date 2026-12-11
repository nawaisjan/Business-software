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
  it("keeps the minus on negative stock and leaves out a missing unit name", () => {
    expect(packBreakdown(-25, "tea", "Piece", packs)).toBe("−2 Carton 1 Piece");
    expect(packBreakdown(13, "tea", null, packs)).toBe("1 Carton 1");
  });
});
