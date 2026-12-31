import { describe, it, expect } from "vitest";
import { billProfit, billTaxSummary, calculateInvoiceTotals, lineTaxRule, pricedPerPack, type TaxRule } from "./calculate-totals";

describe("calculateInvoiceTotals", () => {
  it("sums line items with no discount or tax", async () => {
    const result = calculateInvoiceTotals([
      { qty: 2, unitPrice: 50000 },
      { qty: 1, unitPrice: 25000 },
    ]);
    expect(result.subtotal).toBe(125000);
    expect(result.discountAmount).toBe(0);
    expect(result.taxAmount).toBe(0);
    expect(result.total).toBe(125000);
  });

  it("applies a percent discount before tax", async () => {
    const result = calculateInvoiceTotals(
      [{ qty: 1, unitPrice: 100000, tax: { rate: 500, kind: "charged" } }],
      { percent: 10 },
      { pricesIncludeTax: false },
    );
    expect(result.discountAmount).toBe(10000);
    expect(result.taxAmount).toBe(4500);
    expect(result.total).toBe(94500);
  });

  it("prefers a flat discount over percent when both are given", async () => {
    const result = calculateInvoiceTotals([{ qty: 1, unitPrice: 100000 }], {
      percent: 50,
      flatAmount: 15000,
    });
    expect(result.discountAmount).toBe(15000);
    expect(result.total).toBe(85000);
  });

  it("never lets discount exceed the subtotal", async () => {
    const result = calculateInvoiceTotals([{ qty: 1, unitPrice: 1000 }], { flatAmount: 999999 });
    expect(result.discountAmount).toBe(1000);
    expect(result.total).toBe(0);
  });

  it("returns zero totals for an empty cart", async () => {
    const result = calculateInvoiceTotals([]);
    expect(result.total).toBe(0);
  });

  describe("sales tax per line", () => {
    const std: TaxRule = { rate: 1800, kind: "charged" };
    const inclusive = { pricesIncludeTax: true };
    const onTop = { pricesIncludeTax: false };

    it("prices include tax: the price stays, the tax is the part above price ÷ 1.18", () => {
      const r = calculateInvoiceTotals([{ qty: 1, unitPrice: 11800, tax: std }], undefined, inclusive);
      expect(r.lines[0]).toEqual({
        itemDiscount: 0,
        lineTotal: 11800,
        discount: 0,
        taxable: 10000,
        tax: 1800,
        furtherTax: 0,
        amount: 11800,
      });
      expect(r).toMatchObject({ subtotal: 11800, taxAmount: 1800, total: 11800 });
    });

    it("tax on top: added to the price", () => {
      const r = calculateInvoiceTotals([{ qty: 2, unitPrice: 5000, tax: std }], undefined, onTop);
      expect(r.lines[0]).toEqual({
        itemDiscount: 0,
        lineTotal: 10000,
        discount: 0,
        taxable: 10000,
        tax: 1800,
        furtherTax: 0,
        amount: 11800,
      });
      expect(r).toMatchObject({ subtotal: 10000, taxAmount: 1800, total: 11800 });
    });

    it("a mixed bill: only charged lines carry tax (paid-before, medicine and exempt goods don't)", () => {
      const r = calculateInvoiceTotals(
        [
          { qty: 1, unitPrice: 10000, tax: std },
          { qty: 1, unitPrice: 10000, tax: { rate: 1000, kind: "charged" } },
          { qty: 1, unitPrice: 10000, tax: { rate: 1800, kind: "paid_before" } },
          { qty: 1, unitPrice: 10000, tax: { rate: 100, kind: "paid_before" } },
          { qty: 1, unitPrice: 10000, tax: { rate: 0, kind: "exempt" } },
          { qty: 1, unitPrice: 10000, tax: null },
        ],
        undefined,
        onTop,
      );
      expect(r.lines.map((l) => l.tax)).toEqual([1800, 1000, 0, 0, 0, 0]);
      expect(r).toMatchObject({ subtotal: 60000, taxAmount: 2800, total: 62800 });
    });

    it("a shop without sales tax ignores the lines' rules", () => {
      const r = calculateInvoiceTotals([{ qty: 1, unitPrice: 10000, tax: std }]);
      expect(r).toMatchObject({ taxAmount: 0, total: 10000 });
    });

    it("spreads the bill discount over the lines by share, then taxes what's left", () => {
      // Rs 300 + Rs 100, Rs 40 off: Rs 30 and Rs 10 off each.
      const r = calculateInvoiceTotals(
        [
          { qty: 1, unitPrice: 30000, tax: std },
          { qty: 1, unitPrice: 10000, tax: { rate: 0, kind: "exempt" } },
        ],
        { flatAmount: 4000 },
        onTop,
      );
      expect(r.lines.map((l) => [l.discount, l.taxable, l.tax, l.amount])).toEqual([
        [3000, 27000, 4860, 31860],
        [1000, 9000, 0, 9000],
      ]);
      expect(r).toMatchObject({ discountAmount: 4000, taxAmount: 4860, total: 40860 });
    });

    it("discount shares are whole paisa that add up exactly and never exceed a line", () => {
      // Rs 1 × 3, Rs 2.99 off: a naive "leftover on the largest line" would take Rs 1.01 off a Rs 1 line.
      const r = calculateInvoiceTotals(
        [1, 2, 3].map(() => ({ qty: 1, unitPrice: 100, tax: std })),
        { flatAmount: 299 },
        inclusive,
      );
      expect(r.lines.map((l) => l.discount)).toEqual([100, 100, 99]);
      expect(r.lines.every((l) => l.amount >= 0)).toBe(true);
      expect(r.total).toBe(1);
    });

    it("rounds per line; each line's parts add back to its amount, and the lines to the total", () => {
      const r = calculateInvoiceTotals(
        [
          { qty: 3, unitPrice: 99, tax: std },
          { qty: 7, unitPrice: 133, tax: { rate: 1000, kind: "charged" } },
          { qty: 1, unitPrice: 1, tax: std },
        ],
        { percent: 7 },
        inclusive,
      );
      for (const l of r.lines) {
        expect(l.taxable + l.tax).toBe(l.amount);
        expect(l.lineTotal - l.discount).toBe(l.amount); // inclusive: the tax is inside the price
      }
      expect(r.total).toBe(r.subtotal - r.discountAmount);
      expect(r.lines.reduce((s, l) => s + l.tax, 0)).toBe(r.taxAmount);
    });
  });

  describe("lineTaxRule", () => {
    const types = [
      { id: "std", rate: 1800, kind: "charged" as const, isDefault: true },
      { id: "ex", rate: 0, kind: "exempt" as const, isDefault: false },
    ];
    it("uses the item's own type, else the shop's default; none when the shop has no types", () => {
      expect(lineTaxRule("ex", types)).toEqual({ rate: 0, kind: "exempt" });
      expect(lineTaxRule(null, types)).toEqual({ rate: 1800, kind: "charged" });
      expect(lineTaxRule("archived-or-unknown", types)).toEqual({ rate: 1800, kind: "charged" });
      expect(lineTaxRule("ex", [])).toBeNull();
    });
  });
});

describe("billTaxSummary", () => {
  it("groups a bill's lines per rate: charged rates highest first, then taxed before, then exempt; rows add up to the lines", () => {
    const lines = [
      { rate: 1800, kind: "charged" as const, taxable: 10000, tax: 1800 },
      { rate: null, kind: "exempt" as const, taxable: 500, tax: 0 },
      { rate: 1000, kind: "charged" as const, taxable: 2000, tax: 200 },
      { rate: 1800, kind: "paid_before" as const, taxable: 700, tax: 0 },
      { rate: 1800, kind: "charged" as const, taxable: 3000, tax: 540 },
      { rate: null, kind: null, taxable: 100, tax: 0 },
    ];
    expect(billTaxSummary(lines)).toEqual([
      { kind: "charged", rate: 1800, taxable: 13000, tax: 2340 },
      { kind: "charged", rate: 1000, taxable: 2000, tax: 200 },
      { kind: "paid_before", rate: 1800, taxable: 700, tax: 0 },
      { kind: "exempt", rate: 0, taxable: 600, tax: 0 },
    ]);
    expect(billTaxSummary([])).toEqual([]);
  });
});

describe("billProfit (owner's view while billing)", () => {
  // 10 Chai at Rs 480 that cost Rs 420 each (paisa).
  const chai = { qty: 10, unitPrice: 48000 };
  const cost = 42000;

  it("takings minus cost, with the percent of takings", () => {
    const totals = calculateInvoiceTotals([chai]);
    expect(billProfit(totals, [{ qty: 10, cost }])).toEqual({ profit: 60000, percent: 12.5, costUnknown: 0 });
  });

  it("a big discount shows as a loss", () => {
    const totals = calculateInvoiceTotals([chai], { flatAmount: 70000 });
    expect(billProfit(totals, [{ qty: 10, cost }]).profit).toBe(-10000);
  });

  it("sales tax is never profit: tax on top and tax inside the price both leave it out", () => {
    const tax: TaxRule = { rate: 1800, kind: "charged" };
    const onTop = calculateInvoiceTotals([{ ...chai, tax }], undefined, { pricesIncludeTax: false });
    expect(billProfit(onTop, [{ qty: 10, cost }]).profit).toBe(60000);
    const inside = calculateInvoiceTotals([{ ...chai, tax }], undefined, { pricesIncludeTax: true });
    // Rs 4,800 includes 18% tax: takings 406,780 paisa (4800 ÷ 1.18), cost 420,000.
    expect(billProfit(inside, [{ qty: 10, cost }]).profit).toBe(406780 - 420000);
  });

  it("a line with no known cost is left out and counted, not taken as free", () => {
    const totals = calculateInvoiceTotals([chai, { qty: 1, unitPrice: 10000 }]);
    expect(
      billProfit(totals, [
        { qty: 10, cost },
        { qty: 1, cost: null },
      ]),
    ).toEqual({
      profit: 60000,
      percent: 12.5,
      costUnknown: 1,
    });
    expect(billProfit(calculateInvoiceTotals([]), [])).toEqual({ profit: 0, percent: null, costUnknown: 0 });
  });
});

describe("extra charges", () => {
  it("are added after the discount and tax: never discounted, never taxed", () => {
    const gst: TaxRule = { rate: 1800, kind: "charged" };
    const totals = calculateInvoiceTotals(
      [{ qty: 1, unitPrice: 10000, tax: gst }],
      { percent: 10 },
      { pricesIncludeTax: false },
      500,
    );
    // 100 − 10% = 90, + 18% tax = 16.20, + 5 delivery.
    expect(totals).toMatchObject({ discountAmount: 1000, taxAmount: 1620, charges: 500, total: 9000 + 1620 + 500 });
    expect(totals.lines[0]!.amount).toBe(10620);
    // None, or a negative slip of the hand: nothing added.
    expect(calculateInvoiceTotals([{ qty: 1, unitPrice: 10000 }], undefined, undefined, -300)).toMatchObject({
      charges: 0,
      total: 10000,
    });
  });
});

describe("pricedPerPack with packs that hold parts", () => {
  it("prices whole thaans per thaan (45 Gaz = 2 Thaan of 22.5) and anything else per gaz", () => {
    expect(pricedPerPack(45, 300, 22.5)).toEqual({ qty: 2, unitPrice: 675000 });
    expect(pricedPerPack(10, 300, 22.5)).toEqual({ qty: 10, unitPrice: 30000 });
  });
  it("counts whole packs exactly despite float maths (3.3 Kg = 3 bags of 1.1)", () => {
    expect(pricedPerPack(3.3, 100, 1.1)).toEqual({ qty: 3, unitPrice: 11000 });
  });
});
