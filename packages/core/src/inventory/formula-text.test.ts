import { describe, it, expect } from "vitest";
import { formulaKey, formulaText, parseFormula, readComposition, sameFormula } from "./formula-text";
import { compositionSchema } from "../validation/formula.schema";

describe("compositionSchema", () => {
  it("tidies spaces, keeps the strength as typed, and drops blank rows", () => {
    expect(
      compositionSchema.parse([
        { salt: "  Paracetamol ", strength: " 500  mg " },
        { salt: "Caffeine", strength: "" },
        { salt: "  ", strength: "" },
      ]),
    ).toEqual([
      { salt: "Paracetamol", strength: "500 mg" },
      { salt: "Caffeine", strength: null },
    ]);
  });
  it("refuses the same salt twice, ignoring case and spaces", () => {
    expect(() => compositionSchema.parse([{ salt: "Paracetamol" }, { salt: " paracetamol" }])).toThrow(/twice/);
  });
  it("refuses a strength without a salt and more than 6 salts", () => {
    expect(() => compositionSchema.parse([{ salt: "", strength: "500mg" }])).toThrow(/salt/i);
    expect(() => compositionSchema.parse(Array.from({ length: 7 }, (_, i) => ({ salt: `Salt ${i}` })))).toThrow(/6/);
  });
});

describe("formula text", () => {
  const combo = [
    { salt: "Paracetamol", strength: "500mg" },
    { salt: "Caffeine", strength: "65mg" },
  ];
  it("reads as words and is null when empty", () => {
    expect(formulaText(combo)).toBe("Paracetamol 500mg + Caffeine 65mg");
    expect(formulaText([{ salt: "Amoxicillin", strength: null }])).toBe("Amoxicillin");
    expect(formulaText([])).toBeNull();
  });
  it("reads stored JSON safely", () => {
    expect(readComposition(JSON.stringify(combo))).toEqual(combo);
    expect(readComposition(null)).toEqual([]);
    expect(readComposition("not json")).toEqual([]);
  });
  it("gives the same key whatever the order, case or spacing", () => {
    const other = [
      { salt: "caffeine", strength: "65 MG" },
      { salt: "PARACETAMOL", strength: "500mg" },
    ];
    expect(formulaKey(other)).toBe(formulaKey(combo));
    expect(formulaKey([{ salt: "Paracetamol", strength: "650mg" }])).not.toBe(
      formulaKey([{ salt: "Paracetamol", strength: "500mg" }]),
    );
    expect(formulaKey([])).toBeNull();
  });
});

describe("parseFormula (Excel's Formula column)", () => {
  it("splits on + and finds where the strength starts", () => {
    expect(parseFormula("Paracetamol 500mg + Caffeine 65 mg")).toEqual([
      { salt: "Paracetamol", strength: "500mg" },
      { salt: "Caffeine", strength: "65 mg" },
    ]);
    expect(parseFormula("Vitamin B12 1000mcg")).toEqual([{ salt: "Vitamin B12", strength: "1000mcg" }]);
    expect(parseFormula("Amoxicillin + Clavulanic Acid")).toEqual([
      { salt: "Amoxicillin", strength: null },
      { salt: "Clavulanic Acid", strength: null },
    ]);
    expect(parseFormula("  ")).toEqual([]);
  });
});

describe("sameFormula", () => {
  const json = (salt: string, strength: string) => JSON.stringify([{ salt, strength }]);
  const item = (id: string, composition: string | null, salePrice: number, currentStock: number, cantSell = 0) => ({
    id,
    composition,
    salePrice,
    currentStock,
    cantSell,
  });
  const panadol = item("panadol", json("Paracetamol", "500mg"), 3500, 0);
  const list = [
    panadol,
    item("febrol", json("paracetamol", "500 mg"), 4000, 10),
    item("calpol", json("Paracetamol", "500mg"), 3000, 5),
    item("expired", json("Paracetamol", "500mg"), 2000, 5, 5),
    item("strong", json("Paracetamol", "650mg"), 5000, 3),
    item("brufen", json("Ibuprofen", "400mg"), 2500, 9),
    item("plain", null, 100, 9),
  ];
  it("lists the same salts and strengths, sellable first, then cheapest; other strengths apart", () => {
    const { same, otherStrengths } = sameFormula(panadol, list);
    expect(same.map((i) => i.id)).toEqual(["calpol", "febrol", "expired"]);
    expect(otherStrengths.map((i) => i.id)).toEqual(["strong"]);
  });
  it("is empty for an item without a formula", () => {
    expect(sameFormula(list[6]!, list)).toEqual({ same: [], otherStrengths: [] });
  });
});
