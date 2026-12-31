import { describe, expect, it } from "vitest";
import { qtyForAmount } from "./unit-decimals";

/** What a bill line comes to (calculate-totals: qty × unit price, rounded to paisa). */
const lineTotal = (r: { qty: number; unitPrice: number }) => Math.round(r.qty * r.unitPrice);

describe("qtyForAmount (sell by amount: 'Rs 100 ki cheeni')", () => {
  it("Rs 100 at Rs 165/kg: weighs 0.606 kg and the line is exactly Rs 100", () => {
    const r = qtyForAmount(10000, 16500, 3)!;
    expect(r.qty).toBe(0.606);
    expect(lineTotal(r)).toBe(10000);
    expect(r.unitPrice).toBeGreaterThanOrEqual(16500);
  });

  it("never gives more than the money pays for, and never prices below the item's price", () => {
    for (const price of [16500, 28000, 9999, 120000, 333300]) {
      for (const amount of [1000, 5000, 10000, 25000, 100000, 123456]) {
        const r = qtyForAmount(amount, price, 3);
        if (!r) continue;
        expect(r.qty).toBeLessThanOrEqual(amount / price);
        expect(r.unitPrice).toBeGreaterThanOrEqual(price);
        expect(r.qty).toBeGreaterThan(amount / price - 20 / 1000);
        expect(lineTotal(r)).toBe(amount);
      }
    }
  });

  it("is exact for an even amount (Rs 280 at Rs 280/kg is 1 kg at the item's price)", () => {
    expect(qtyForAmount(28000, 28000, 3)).toEqual({ qty: 1, unitPrice: 28000 });
  });

  it("Rs 1000 at Rs 280/kg: a gram or two less so the line is exactly Rs 1000, not Rs 999.99", () => {
    const r = qtyForAmount(100000, 28000, 3)!;
    expect(lineTotal(r)).toBe(100000);
    expect(r.qty).toBeGreaterThanOrEqual(3.565);
  });

  it("follows the unit's decimals (2 for Gaz)", () => {
    const r = qtyForAmount(50000, 30000, 2)!;
    expect(r.qty).toBeLessThanOrEqual(1.66);
    expect(r.qty).toBeGreaterThanOrEqual(1.6);
    expect(lineTotal(r)).toBe(50000);
  });

  it("refuses an amount too small to weigh, a zero amount and a free item", () => {
    expect(qtyForAmount(10, 28000, 3)).toBeNull();
    expect(qtyForAmount(0, 28000, 3)).toBeNull();
    expect(qtyForAmount(10000, 0, 3)).toBeNull();
  });
});
