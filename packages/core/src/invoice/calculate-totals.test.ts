import { describe, it, expect } from "vitest";
import { calculateInvoiceTotals } from "./calculate-totals";

describe("calculateInvoiceTotals", () => {
  it("sums line items with no discount or tax", () => {
    const result = calculateInvoiceTotals([
      { qty: 2, unitPrice: 50000 },
      { qty: 1, unitPrice: 25000 },
    ]);
    expect(result.subtotal).toBe(125000);
    expect(result.discountAmount).toBe(0);
    expect(result.taxAmount).toBe(0);
    expect(result.total).toBe(125000);
  });

  it("applies a percent discount before tax", () => {
    const result = calculateInvoiceTotals(
      [{ qty: 1, unitPrice: 100000 }],
      { percent: 10 },
      { percent: 5 },
    );
    expect(result.discountAmount).toBe(10000);
    expect(result.taxAmount).toBe(4500);
    expect(result.total).toBe(94500);
  });

  it("prefers a flat discount over percent when both are given", () => {
    const result = calculateInvoiceTotals([{ qty: 1, unitPrice: 100000 }], {
      percent: 50,
      flatAmount: 15000,
    });
    expect(result.discountAmount).toBe(15000);
    expect(result.total).toBe(85000);
  });

  it("never lets discount exceed the subtotal", () => {
    const result = calculateInvoiceTotals([{ qty: 1, unitPrice: 1000 }], { flatAmount: 999999 });
    expect(result.discountAmount).toBe(1000);
    expect(result.total).toBe(0);
  });

  it("returns zero totals for an empty cart", () => {
    const result = calculateInvoiceTotals([]);
    expect(result.total).toBe(0);
  });
});
