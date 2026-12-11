import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { busyDay } from "../test-utils/busy-day";
import { insertRow } from "../lib/db";
import { createItem } from "../inventory/create-item";
import { createSale } from "../invoice/create-sale";
import { voidSale } from "../invoice/void-sale";
import { createParty } from "../ledger/create-party";
import { getBalanceSheet, getProfitAndLoss } from "../books/statements";
import { getHomeOverview } from "./get-home-overview";
import { listAccountsWithBalance } from "../accounts/list-accounts-with-balance";
import { getReceivablesAgeing } from "../reports/get-receivables-ageing";

const DAY = 86_400_000;
const now = Date.now();
const all = { start: 0, end: now + 60_000 };
const none = { start: 0, end: 1 };

describe("Home overview (integration)", () => {
  it("a busy day: every card matches the reports behind it", async () => {
    const { db, businessId } = await busyDay();
    const home = await getHomeOverview(db, businessId, { current: all, previous: none, bars: [all], asOf: all.end });
    const pl = await getProfitAndLoss(db, businessId, [all]);
    const sheet = await getBalanceSheet(db, businessId, [{ asOf: all.end, yearStart: 0 }]);
    const line = (rows: { name: string; amounts: number[] }[], name: string) => rows.find((r) => r.name === name)?.amounts[0];

    expect(home.sales).toEqual([pl.sales.totals[0], 0]);
    expect(home.profit[0]).toBe(pl.profit[0]);
    expect(home.expenses[0]).toBe(pl.costs.totals[0]);
    expect(home.chart).toMatchObject({ sales: [pl.sales.totals[0]], profit: [pl.profit[0]], expenses: [pl.costs.totals[0]] });
    expect(home.chart.bills).toEqual([home.bills[0]]);
    expect(home.stockValue).toBe(line(sheet.own.rows, "Stock"));
    // Cash & bank as the Cash & Bank screen shows it (its own ledger, not the books).
    const screen = await listAccountsWithBalance(db, { businessId });
    expect(home.cashBank.reduce((s, a) => s + a.balance, 0)).toBe(screen.reduce((s, a) => s + a.balance, 0));
    expect(home.youOwe.total).toBeGreaterThan(0);
    expect(home.youOwe.suppliers).toBe(1);
    expect(home.bestSellers.length).toBeGreaterThan(0);
    expect(home.bestSellers[0]!.sales).toBeGreaterThanOrEqual(home.bestSellers.at(-1)!.sales);
  });

  describe("a small shop", () => {
    let db: Awaited<ReturnType<typeof createTestDb>>;
    let businessId: string;
    let warehouseId: string;
    let soapId: string;
    let cashId: string;
    beforeEach(async () => {
      db = await createTestDb();
      businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
      warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
      cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" })).id;
      soapId = (await createItem(db, { businessId, warehouseId }, { name: "Soap", salePrice: 150, purchasePrice: 100, openingStock: 5, minStockAlert: 4 })).id;
    });
    const sell = (date: number, qty: number, partyId: string | null = null) =>
      createSale(
        db,
        { businessId, warehouseId, ...(partyId ? {} : { amountReceived: qty * 150, receivingAccountId: cashId }) },
        { partyId, date, channel: partyId ? "invoice" : "pos", items: [{ itemId: soapId, qty, unitPrice: 150 }] },
      );

    it("compares the period with the one before, by bar; a voided sale comes off; nothing yet reads as zero", async () => {
      const empty = await getHomeOverview(db, businessId, {
        current: { start: now - DAY, end: now },
        previous: { start: now - 2 * DAY, end: now - DAY - 1 },
        bars: [{ start: now - DAY, end: now }],
        asOf: now,
      });
      // Nothing owed is a plain 0, never −0 (it would print as "Rs -0.00").
      expect(Object.is(empty.youOwe.total, 0)).toBe(true);
      expect(empty).toMatchObject({ sales: [0, 0], profit: [0, 0], bills: [0, 0], bestSellers: [] });
      expect(empty.chart).toEqual({ sales: [0], profit: [0], expenses: [0], bills: [0] });

      await sell(now - 30 * 60_000, 1);
      await sell(now - DAY - 30 * 60_000, 2);
      const voided = await sell(now - 20 * 60_000, 1);
      await voidSale(db, { businessId }, voided.id);
      const home = await getHomeOverview(db, businessId, {
        current: { start: now - DAY, end: now + 60_000 },
        previous: { start: now - 2 * DAY, end: now - DAY - 1 },
        bars: [
          { start: now - 2 * DAY, end: now - DAY - 1 },
          { start: now - DAY, end: now + 60_000 },
        ],
        asOf: now,
      });
      expect(home.sales).toEqual([15000, 30000]);
      expect(home.profit).toEqual([5000, 10000]);
      // Bills: the voided one doesn't count; each figure has its own bars.
      expect(home.bills).toEqual([1, 1]);
      expect(home.chart).toEqual({ sales: [30000, 15000], profit: [10000, 5000], expenses: [0, 0], bills: [1, 1] });
      expect(home.bestSellers).toEqual([{ itemId: soapId, name: "Soap", qty: 1, sales: 15000 }]);
    });

    it("customers: what they owe, overdue as the ageing report says", async () => {
      const ali = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0, creditDays: 7 });
      await sell(now - 40 * DAY, 1, ali.id);
      await sell(now - DAY, 1, ali.id);
      const home = await getHomeOverview(db, businessId, { current: all, previous: none, bars: [all], asOf: now });
      const ageing = await getReceivablesAgeing(db, businessId, { asOf: now });
      expect(home.customersOwe).toEqual({ total: 30000, overdue: ageing.totals.overdue, overdueCustomers: ageing.rows.filter((r) => r.overdue > 0).length });
    });

    it("refuses bad periods and too many bars", async () => {
      await expect(getHomeOverview(db, businessId, { current: { start: 5, end: 1 }, previous: none, bars: [all], asOf: now })).rejects.toThrow();
      await expect(getHomeOverview(db, businessId, { current: all, previous: none, bars: Array(32).fill(all), asOf: now })).rejects.toThrow(/chart/);
      // A month of days (more than a report's 24 columns) still draws.
      const month = Array.from({ length: 31 }, (_, i) => ({ start: now - (31 - i) * DAY, end: now - (30 - i) * DAY - 1 }));
      const home = await getHomeOverview(db, businessId, { current: all, previous: none, bars: month, asOf: now });
      expect(home.chart.profit).toHaveLength(31);
      await expect(getHomeOverview(db, businessId, { current: all, previous: none, bars: [all], asOf: Number.NaN })).rejects.toThrow();
    });
  });
});
