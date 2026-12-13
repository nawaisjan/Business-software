import { describe, it, expect } from "vitest";
import { hsCodeSchema } from "./item.schema";

describe("HS code", () => {
  it("keeps FBR's form, adds the dot, drops spaces, and gives back the zeros Excel drops", () => {
    expect(hsCodeSchema.parse("3401.1100")).toBe("3401.1100");
    expect(hsCodeSchema.parse("34011100")).toBe("3401.1100");
    expect(hsCodeSchema.parse(" 3401 1100 ")).toBe("3401.1100");
    expect(hsCodeSchema.parse(3401.11)).toBe("3401.1100");
    expect(hsCodeSchema.parse(34011100)).toBe("3401.1100");
  });

  it("blank is none; anything else is refused with an example", () => {
    expect(hsCodeSchema.parse("")).toBeNull();
    expect(hsCodeSchema.parse(null)).toBeNull();
    for (const bad of ["3401.11", "soap", "3401-1100", "340111000"])
      expect(hsCodeSchema.safeParse(bad).error?.issues[0]?.message).toBe("Enter the HS code like 3401.1100.");
  });
});
