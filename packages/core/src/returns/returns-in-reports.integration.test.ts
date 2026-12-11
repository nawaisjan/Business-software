import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "../invoice/create-sale";
import { createPurchase } from "../invoice/create-purchase";
import { getSaleReport } from "../reports/get-sale-report";
import { getItemProfitSummary } from "../reports/get-item-profit-summary";
import { getDashboardSummary } from "../dashboard/get-dashboard-summary";
import { getDayBook } from "../reports/get-day-book";
import { createSaleReturn } from "./create-sale-return";
import { getReturnableSale } from "./get-returnable-sale";
import { insertRow } from "../lib/db";

describe("returns in reports (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let cupId: string;
  let customerId: string;
  const now = Date.now();
  const range = { dateStart: now - 60_000, dateEnd: now + 60_000 };

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" }))!.id;
    cupId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 20000 }))!.id;
    customerId = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" }))!.id;
    const supplier = (await insertRow(db, parties, { businessId, name: "S", type: "supplier" }))!.id;
    await createPurchase(db, { businessId, warehouseId }, { partyId: supplier, date: now, items: [{ itemId: cupId, qty: 10, unitCost: 100 }] });
  });

  it("net sales, balances, profit and the day book all account for a return", async () => {
    // Credit sale of 4 cups @ 200, 300 paid now.
    const sale = await createSale(
      db,
      { businessId, warehouseId, amountReceived: 300, receivingAccountId: cashId },
      { partyId: customerId, date: now, channel: "invoice", items: [{ itemId: cupId, qty: 4, unitPrice: 200 }] },
    );
    const line = (await getReturnableSale(db, businessId, sale.id))!.lines[0]!;
    // 1 cup back to the khata (restocked), 1 cup damaged with 200 back in cash.
    const ret1 = await createSaleReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: false },
      {
        saleId: sale.id,
        date: now,
        refundMethod: "khata",
        lines: [{ saleItemId: line.saleItemId, qty: 1, restock: true }],
      },
    );
    await createSaleReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: false },
      {
        saleId: sale.id,
        date: now,
        refundMethod: "cash",
        lines: [{ saleItemId: line.saleItemId, qty: 1, restock: false }],
      },
    );

    const report = await getSaleReport(db, { businessId, ...range });
    // 800 sold, 400 returned; 300 paid, 200 of it given back in cash → still owed 800 − 300 + 200 − 400 = 300.
    expect(report.rows[0]).toMatchObject({ returned: 40000, balance: 30000 });
    expect(report.totalAmount).toBe(40000);

    const profit = await getItemProfitSummary(db, { businessId, itemId: cupId, ...range });
    // 2 cups kept: sales 400; cost 4×100 out − 1×100 restocked back (the damaged one stays a loss) = 300.
    expect(profit).toMatchObject({ unitsSold: 2, totalSales: 40000, totalCost: 30000, profit: 10000 });

    const dashboard = await getDashboardSummary(db, { businessId, todayStart: range.dateStart, todayEnd: range.dateEnd });
    expect(dashboard.todaySales).toBe(40000);

    const dayBook = await getDayBook(db, { businessId, ...range });
    expect(
      dayBook
        .filter((r) => r.type === "sale_return")
        .map((r) => r.refNumber)
        .sort(),
    ).toEqual([ret1.returnNumber, "SR-A-000002"].sort());
  });
});
