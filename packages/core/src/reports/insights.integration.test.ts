import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, warehouses, items, parties, accounts, saleItems, users } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "../invoice/create-sale";
import { enableSalesTax } from "../test-utils/sales-tax";
import { voidSale } from "../invoice/void-sale";
import { createPurchase } from "../invoice/create-purchase";
import { createSaleReturn } from "../returns/create-sale-return";
import { createPurchaseReturn } from "../returns/create-purchase-return";
import { getPartyItemBills, getPartyItems, getPurchasedItems } from "./get-party-items";
import { createExpense } from "../expenses/expenses";
import { getStockSummary } from "./get-stock-summary";
import { getProfitReport } from "./get-profit-report";
import { getSalesAnalytics } from "./get-sales-analytics";
import { getReorderList, suggestReorderQty } from "../inventory/get-reorder-list";
import { stockStatus } from "../inventory/stock-status";
import { insertRow } from "../lib/db";

describe("stock status and reorder suggestions", () => {
  it("out at 0 or below; low at or below the level; no level = only when out", async () => {
    expect(stockStatus(0, 5)).toBe("out");
    expect(stockStatus(-2, null)).toBe("out");
    expect(stockStatus(5, 5)).toBe("low");
    expect(stockStatus(6, 5)).toBe("ok");
    expect(stockStatus(1, null)).toBe("ok");
  });
  it("orders enough for 30 days, at least up to twice the level, at least 1", async () => {
    expect(suggestReorderQty(2, 5, 0)).toBe(8); // 10 − 2
    expect(suggestReorderQty(2, 5, 1)).toBe(28); // 30 days − 2
    expect(suggestReorderQty(-3, null, 0.1)).toBe(3); // shortage doesn't add up; 3 for 30 days
    expect(suggestReorderQty(0, null, 0)).toBe(1);
  });
});

describe("insights (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let bankId: string;
  let tea: string;
  let sugar: string;
  let supplier: string;
  let customer: string;
  let n = 0;
  const now = Date.now();
  const range = { dateStart: now - 3_600_000, dateEnd: now + 3_600_000 };

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" }))!.id;
    bankId = (await insertRow(db, accounts, { businessId, name: "JazzCash", type: "bank" }))!.id;
    tea = (await insertRow(db, items, { businessId, name: "Tea", salePrice: 20000, minStockAlert: 5 }))!.id;
    sugar = (await insertRow(db, items, { businessId, name: "Sugar", salePrice: 15000, purchasePrice: 10000 }))!.id;
    supplier = (await insertRow(db, parties, { businessId, name: "Wholesaler", type: "supplier" }))!.id;
    customer = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" }))!.id;
    await createPurchase(
      db,
      { businessId, warehouseId },
      { partyId: supplier, date: now - 1000, items: [{ itemId: tea, qty: 10, unitCost: 100 }] },
    );
  });
  const sell = (lines: { itemId: string; qty: number; unitPrice: number }[], extra: Record<string, unknown> = {}) =>
    createSale(
      db,
      { businessId, warehouseId, invoiceNumber: `INV-${++n}` },
      { partyId: customer, date: now, items: lines, channel: "pos", payments: [], ...extra },
    );

  it("profit: bill discount comes off sales and tax doesn't count", async () => {
    // Tea 2 × 200 = 400 (cost 2 × 100), Sugar 1 × 150 = 150 (no stock: costed at its purchase price, 100). 10% off, 10% tax.
    await enableSalesTax(db, businessId, 10);
    await sell(
      [
        { itemId: tea, qty: 2, unitPrice: 200 },
        { itemId: sugar, qty: 1, unitPrice: 150 },
      ],
      { partyId: customer, discountPercent: 10 },
    );
    const r = await getProfitReport(db, { businessId, ...range });
    expect(r.summary).toMatchObject({ sales: 49_500, returns: 0, netSales: 49_500, estimatedUnits: 0 });
    expect(r.summary.cost).toBe(20_000 + 10_000);
    expect(r.summary.grossProfit).toBe(19_500);
    expect(r.items.map((i) => [i.name, i.sales, i.profit])).toEqual([
      ["Tea", 36_000, 16_000],
      ["Sugar", 13_500, 3_500],
    ]);
    expect(r.bills).toHaveLength(1);
    expect(r.bills[0]).toMatchObject({ partyName: "Ali", sales: 49_500, profit: 19_500, hasReturns: false });
  });

  it("profit: a line with no cost at all is counted as estimated (at today's purchase price)", async () => {
    const gift = (await insertRow(db, items, { businessId, name: "Gift", salePrice: 5000 }))!.id;
    await sell([{ itemId: gift, qty: 2, unitPrice: 50 }]);
    await db.update(items).set({ purchasePrice: 3000 }).where(eq(items.id, gift));
    const r = await getProfitReport(db, { businessId, ...range });
    expect(r.summary).toMatchObject({ estimatedUnits: 2, cost: 6_000, grossProfit: 4_000 });
  });

  it("profit: returns take sales back, restocked ones their cost too; expenses make net profit; voids count for nothing", async () => {
    const sale = await sell([{ itemId: tea, qty: 4, unitPrice: 200 }]);
    const lineId = (await db.select({ id: saleItems.id }).from(saleItems).where(eq(saleItems.saleId, sale.id)))[0]!.id;
    const ctx = { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: false };
    await createSaleReturn(db, ctx, {
      saleId: sale.id,
      date: now,
      refundMethod: "khata",
      lines: [{ saleItemId: lineId, qty: 1, restock: true }],
    });
    await createSaleReturn(db, ctx, {
      saleId: sale.id,
      date: now,
      refundMethod: "khata",
      lines: [{ saleItemId: lineId, qty: 1, restock: false }],
    });
    await voidSale(db, { businessId }, (await sell([{ itemId: tea, qty: 1, unitPrice: 200 }])).id);
    await createExpense(db, { businessId }, { amount: 50, category: "Tea", accountId: cashId, date: now });
    const r = await getProfitReport(db, { businessId, ...range });
    // 800 sold, 400 returned; cost 400 − 100 (restocked) = 300; damaged unit's cost is a loss.
    expect(r.summary).toMatchObject({
      sales: 80_000,
      returns: 40_000,
      netSales: 40_000,
      cost: 30_000,
      grossProfit: 10_000,
      expenses: 5_000,
      netProfit: 5_000,
    });
    expect(r.items[0]).toMatchObject({ name: "Tea", units: 2, sales: 40_000, cost: 30_000 });
    expect(r.bills).toHaveLength(1);
    expect(r.bills[0]).toMatchObject({ sales: 40_000, cost: 30_000, hasReturns: true });
    // One item's slice leaves expenses out.
    expect((await getProfitReport(db, { businessId, ...range, itemId: tea })).summary.expenses).toBe(0);
  });

  it("profit per customer adds up to the shop's; one customer's items take their returns off; voids and other branches count for nothing", async () => {
    const bilal = (await insertRow(db, parties, { businessId, name: "Bilal", type: "customer" }))!.id;
    const ali = await sell([
      { itemId: tea, qty: 2, unitPrice: 200 },
      { itemId: sugar, qty: 1, unitPrice: 150 },
    ]);
    await sell([{ itemId: tea, qty: 1, unitPrice: 200 }], { partyId: null, payments: [{ accountId: cashId, amount: 200 }] });
    await sell([{ itemId: tea, qty: 1, unitPrice: 200 }], { partyId: bilal });
    await voidSale(db, { businessId }, (await sell([{ itemId: tea, qty: 3, unitPrice: 200 }])).id);
    const teaLine = (await db.select().from(saleItems).where(eq(saleItems.saleId, ali.id))).find((l) => l.itemId === tea)!;
    await createSaleReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: false },
      { saleId: ali.id, date: now, refundMethod: "khata", lines: [{ saleItemId: teaLine.id, qty: 1, restock: true }] },
    );

    const all = await getProfitReport(db, { businessId, ...range });
    expect(all.customers.map((c) => [c.name, c.bills, c.sales, c.cost, c.profit])).toEqual([
      ["Ali", 1, 35_000, 20_000, 15_000],
      // Equal profit: by name, walk-ins last.
      ["Bilal", 1, 20_000, 10_000, 10_000],
      [null, 1, 20_000, 10_000, 10_000],
    ]);
    expect(all.customers.reduce((s, c) => s + c.sales, 0)).toBe(all.summary.netSales);
    expect(all.customers.reduce((s, c) => s + c.profit, 0)).toBe(all.summary.grossProfit);

    const aliOnly = await getProfitReport(db, { businessId, ...range, partyId: customer });
    expect(aliOnly.items.map((i) => [i.name, i.units, i.sales, i.cost])).toEqual([
      ["Tea", 1, 20_000, 10_000],
      ["Sugar", 1, 15_000, 10_000],
    ]);
    expect(aliOnly.summary).toMatchObject({ netSales: 35_000, expenses: 0 });
    // These sales were made with no branch: another branch's view has none of them.
    expect((await getProfitReport(db, { businessId, ...range, branchId: crypto.randomUUID() })).summary.netSales).toBe(0);
  });

  it("items bought from a supplier: units and amount paid, less what went back; other suppliers' bills left out", async () => {
    const other = (await insertRow(db, parties, { businessId, name: "Other", type: "supplier" }))!.id;
    await createPurchase(
      db,
      { businessId, warehouseId },
      { partyId: supplier, date: now, items: [{ itemId: sugar, qty: 5, unitCost: 100 }] },
    );
    await createPurchase(
      db,
      { businessId, warehouseId },
      { partyId: other, date: now, items: [{ itemId: tea, qty: 7, unitCost: 90 }] },
    );
    await createPurchaseReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId },
      { partyId: supplier, date: now, refundMethod: "khata", lines: [{ itemId: tea, qty: 2, unitCost: 100 }] },
    );
    const rows = await getPurchasedItems(db, { businessId, partyId: supplier, ...range });
    expect(rows.map((r) => [r.name, r.units, r.amount])).toEqual([
      ["Tea", 8, 80_000],
      ["Sugar", 5, 50_000],
    ]);
  });

  it("the bills behind one item add up to its row, a return as a minus row that opens the original bill", async () => {
    const first = await sell([
      { itemId: tea, qty: 2, unitPrice: 200 },
      { itemId: tea, qty: 1, unitPrice: 200 },
    ]);
    await sell([{ itemId: tea, qty: 1, unitPrice: 200 }], { discountFlat: 50 });
    await sell([{ itemId: sugar, qty: 1, unitPrice: 150 }]);
    const line = (await db.select().from(saleItems).where(eq(saleItems.saleId, first.id)))[0]!;
    await createSaleReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: false },
      { saleId: first.id, date: now, refundMethod: "khata", lines: [{ saleItemId: line.id, qty: 1, restock: true }] },
    );
    await createPurchaseReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId },
      { partyId: supplier, date: now, refundMethod: "khata", lines: [{ itemId: tea, qty: 2, unitCost: 100 }] },
    );
    for (const [partyId, side] of [
      [customer, "sold"],
      [supplier, "bought"],
    ] as const) {
      const query = { businessId, partyId, side, ...range };
      const item = (await getPartyItems(db, { ...query, withCosts: false })).find((r) => r.itemId === tea)!;
      const bills = await getPartyItemBills(db, { ...query, itemId: tea });
      expect([bills.reduce((s, b) => s + b.units, 0), bills.reduce((s, b) => s + b.amount, 0)]).toEqual([
        item.units,
        item.amount,
      ]);
      expect(bills.every((b) => b.units > 0 === !b.kind.endsWith("Return"))).toBe(true); // bills add, returns take off
    }
    const sold = await getPartyItemBills(db, { businessId, partyId: customer, side: "sold", itemId: tea, ...range });
    // Two lines of the same item on one bill are one row; the discounted bill earns less.
    expect(sold.map((b) => [b.kind, b.units, b.amount])).toEqual(
      expect.arrayContaining([
        ["sale", 3, 60_000],
        ["sale", 1, 15_000],
        ["saleReturn", -1, -20_000],
      ]),
    );
    expect(sold.find((b) => b.kind === "saleReturn")!.billId).toBe(first.id);
    expect(
      await getPartyItemBills(db, { businessId, partyId: customer, side: "sold", itemId: sugar, ...range, branchId: "nowhere" }),
    ).toEqual([]);
  });

  it("an item's own page: every customer's and supplier's bills for it, with their names (walk-in has none)", async () => {
    const other = (await insertRow(db, parties, { businessId, name: "Other", type: "supplier" }))!.id;
    await sell([{ itemId: tea, qty: 2, unitPrice: 200 }]);
    await sell([{ itemId: tea, qty: 1, unitPrice: 200 }], { partyId: null, payments: [{ accountId: cashId, amount: 200 }] });
    await sell([{ itemId: sugar, qty: 1, unitPrice: 150 }]);
    await createPurchase(
      db,
      { businessId, warehouseId },
      { partyId: other, date: now, items: [{ itemId: tea, qty: 7, unitCost: 90 }] },
    );

    const sold = await getPartyItemBills(db, { businessId, side: "sold", itemId: tea, ...range });
    expect(sold.map((b) => [b.partyName, b.units, b.amount]).sort()).toEqual([
      // sort(): a walk-in (no name) comes first.
      [null, 1, 20_000],
      ["Ali", 2, 40_000],
    ]);
    const bought = await getPartyItemBills(db, { businessId, side: "bought", itemId: tea, ...range });
    // The opening purchase (Wholesaler) and the one from another supplier, newest first.
    expect(bought.map((b) => [b.kind, b.partyName, b.units])).toEqual([
      ["purchase", "Other", 7],
      ["purchase", "Wholesaler", 10],
    ]);
    // The same item rows add up whichever way they're asked for.
    const [item] = (await getPartyItems(db, { businessId, side: "sold", ...range, withCosts: false })).filter(
      (r) => r.itemId === tea,
    );
    expect(sold.reduce((s, b) => s + b.amount, 0)).toBe(item!.amount);
  });

  it("reorder list: low and out items with speed, suggestion and last supplier; summary counts agree", async () => {
    await sell([{ itemId: tea, qty: 6, unitPrice: 200 }]); // 10 − 6 = 4 ≤ 5 → low
    const list = await getReorderList(db, businessId, now);
    expect(list.map((r) => [r.name, r.status])).toEqual([
      ["Sugar", "out"],
      ["Tea", "low"],
    ]);
    const teaRow = list.find((r) => r.name === "Tea")!;
    expect(teaRow).toMatchObject({
      stock: 4,
      reorderLevel: 5,
      avgDailySales: 0.2,
      daysLeft: 20,
      suggestedQty: 6,
      supplierName: "Wholesaler",
      lastCost: 10_000,
    });
    expect(list.find((r) => r.name === "Sugar")).toMatchObject({
      supplierId: null,
      lastCost: 10_000,
      suggestedQty: 1,
      daysLeft: null,
    });
    const summary = await getStockSummary(db, businessId);
    expect([summary.lowStockCount, summary.criticalStockCount]).toEqual([1, 1]);
  });

  it("analytics: totals vs previous period, by hour, top items and customers, payment mix", async () => {
    await sell([{ itemId: tea, qty: 2, unitPrice: 200 }], {
      partyId: customer,
      payments: [
        { accountId: cashId, amount: 100 },
        { accountId: bankId, amount: 200 },
      ],
    });
    await sell([{ itemId: sugar, qty: 1, unitPrice: 150 }], { partyId: null, payments: [{ accountId: cashId, amount: 150 }] });
    await voidSale(
      db,
      { businessId },
      (await sell([{ itemId: tea, qty: 1, unitPrice: 200 }], { payments: [{ accountId: cashId, amount: 200 }] })).id,
    );
    const a = await getSalesAnalytics(db, { businessId, ...range, utcOffsetMinutes: 300 });
    expect(a.current).toEqual({ netSales: 55_000, bills: 2, avgBill: 27_500, itemsSold: 3, returns: 0 });
    expect(a.previous.bills).toBe(0);
    expect(a.daily.reduce((s, d) => s + d.netSales, 0)).toBe(55_000);
    const hour = Math.floor(((now + 300 * 60_000) % 86_400_000) / 3_600_000);
    expect(a.byHour[hour]).toBe(55_000);
    expect(a.byWeekday.reduce((s, v) => s + v, 0)).toBe(55_000);
    expect(a.topItems.map((i) => i.name)).toEqual(["Tea", "Sugar"]);
    // The range stops at "now": a month that has just started compares with the same few days before.
    const month = await getSalesAnalytics(db, {
      businessId,
      dateStart: now - 2 * 86_400_000,
      dateEnd: now + 28 * 86_400_000,
      utcOffsetMinutes: 0,
      asOf: now + 1000,
    });
    expect(month.daily).toHaveLength(3);
    expect(month.current.netSales).toBe(55_000);
    expect(a.topCustomers).toEqual([{ partyId: customer, name: "Ali", bills: 1, sales: 40_000 }]);
    expect(Object.fromEntries(a.payments.map((p) => [p.accountName, p.amount]))).toEqual({ Cash: 25_000, JazzCash: 20_000 });
    expect(a.onKhata).toBe(10_000);
  });

  it("sales by staff: each person's bills and average, staff who left still count, unknown sellers grouped", async () => {
    const person = async (name: string, archivedAt: number | null = null) =>
      (await insertRow(db, users, { businessId, name, role: "cashier", pinHash: "x", archivedAt }))!.id;
    const bilal = await person("Bilal");
    const sana = await person("Sana", now - 1000);
    const sellAs = (createdBy: string | undefined, unitPrice: number) =>
      createSale(
        db,
        { businessId, warehouseId, invoiceNumber: `INV-${++n}`, createdBy },
        {
          partyId: null,
          date: now,
          items: [{ itemId: tea, qty: 1, unitPrice }],
          channel: "pos",
          payments: [{ accountId: cashId, amount: unitPrice }],
        },
      );
    await sellAs(bilal, 200);
    await sellAs(bilal, 100);
    await sellAs(sana, 400);
    const voided = await sellAs(sana, 900);
    await voidSale(db, { businessId }, voided.id);
    await sellAs(undefined, 50);
    const a = await getSalesAnalytics(db, { businessId, ...range, utcOffsetMinutes: 0 });
    expect(a.byStaff).toEqual([
      { userId: sana, name: "Sana", left: true, bills: 1, sales: 40_000, avgBill: 40_000 },
      { userId: bilal, name: "Bilal", left: false, bills: 2, sales: 30_000, avgBill: 15_000 },
      { userId: null, name: null, left: false, bills: 1, sales: 5_000, avgBill: 5_000 },
    ]);
  });

  it("never mixes businesses", async () => {
    await sell([{ itemId: tea, qty: 1, unitPrice: 200 }]);
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "other" }))!.id;
    expect((await getProfitReport(db, { businessId: other, ...range })).items).toEqual([]);
    expect((await getSalesAnalytics(db, { businessId: other, ...range, utcOffsetMinutes: 0 })).current.bills).toBe(0);
    expect(await getReorderList(db, other, now)).toEqual([]);
  });
});
