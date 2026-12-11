import { describe, it, expect, beforeEach } from "vitest";
import { accounts, businesses, items, parties, sales, warehouses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createSale } from "./create-sale";
import { voidSale } from "./void-sale";
import { getSaleDetail } from "./get-sale-detail";
import { checkBooks } from "../books/post-history";
import { getPartyBalance } from "../ledger/get-party-balance";
import { getProfitReport } from "../reports/get-profit-report";
import { getReceivablesAgeing } from "../reports/get-receivables-ageing";

const DAY = 86_400_000;

describe("extra charges and due dates on a sale (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let soap: string;
  let ali: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "retail", defaultCreditDays: 30 })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" })).id;
    soap = (await insertRow(db, items, { businessId, name: "Soap", salePrice: 100000, purchasePrice: 60000 })).id;
    ali = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer", creditDays: 15 })).id;
  });

  const sell = (over: Record<string, unknown> = {}, paid = 0) =>
    createSale(
      db,
      { businessId, warehouseId, cashAccountId: cashId },
      {
        partyId: ali,
        date: Date.now(),
        channel: "invoice",
        items: [{ itemId: soap, qty: 2, unitPrice: 1000 }],
        payments: paid ? [{ accountId: cashId, amount: paid }] : [],
        ...over,
      },
    );

  it("extra charges go on top after the discount (never discounted), are saved with their name, owed, in sales and the books", async () => {
    const sale = await sell({ discountPercent: 10, charges: 200, chargesLabel: " Delivery " });
    // 2,000 − 10% = 1,800, + 200 delivery = 2,000.
    expect(sale).toMatchObject({ subtotal: 200000, discount: 20000, charges: 20000, chargesLabel: "Delivery", total: 200000 });
    expect(await getSaleDetail(db, { businessId, saleId: sale.id })).toMatchObject({ charges: 20000, chargesLabel: "Delivery" });
    expect(await getPartyBalance(db, { businessId, partyId: ali })).toBe(200000);
    // Profit: 1,800 of goods + 200 of charges taken, 1,200 of cost.
    const pl = await getProfitReport(db, { businessId, dateStart: 0, dateEnd: Date.now() + DAY });
    expect(pl.summary).toMatchObject({ sales: 200000, cost: 120000, grossProfit: 80000 });
    expect(pl.bills[0]).toMatchObject({ sales: 200000, profit: 80000 });
    // One item's profit leaves the bill's charges out.
    const soapOnly = await getProfitReport(db, { businessId, dateStart: 0, dateEnd: Date.now() + DAY, itemId: soap });
    expect(soapOnly.summary.sales).toBe(180000);
    expect(await checkBooks(db, businessId)).toEqual([]);
    // Voiding takes the charges back off the khata too.
    await voidSale(db, { businessId }, sale.id);
    expect(await getPartyBalance(db, { businessId, partyId: ali })).toBe(0);
    expect(await checkBooks(db, businessId)).toEqual([]);
  });

  it("a name without an amount saves no charge; a walk-in paying cash pays the charges too", async () => {
    expect(await sell({ chargesLabel: "Delivery" }, 2000)).toMatchObject({ charges: 0, chargesLabel: null, total: 200000 });
    const walkIn = await sell({ partyId: null, charges: 50, payments: [{ accountId: cashId, amount: 2050 }] });
    expect(walkIn).toMatchObject({ charges: 5000, total: 205000, paymentStatus: "paid", dueDate: null });
    expect(await checkBooks(db, businessId)).toEqual([]);
  });

  it("an unpaid khata bill is due after the customer's credit days, or the shop's, unless a date is chosen; a paid one has none", async () => {
    const date = Date.now() - 2 * DAY;
    expect((await sell({ date })).dueDate).toBe(date + 15 * DAY);
    await db.update(parties).set({ creditDays: null });
    expect((await sell({ date }, 500)).dueDate).toBe(date + 30 * DAY);
    const chosen = date + 7 * DAY;
    expect((await sell({ date, dueDate: chosen })).dueDate).toBe(chosen);
    expect((await sell({ date }, 2000)).dueDate).toBeNull();
    // The bill's own day is fine; the day before is refused and nothing is saved.
    const dayStart = new Date(date).setHours(0, 0, 0, 0);
    expect((await sell({ date, dueDate: dayStart })).dueDate).toBe(dayStart);
    const before = (await db.select().from(sales)).length;
    await expect(sell({ date, dueDate: dayStart - DAY })).rejects.toThrow("can't be before the bill date");
    expect(await db.select().from(sales)).toHaveLength(before);
  });

  it("overdue follows each bill's own due date: not on the due day, from the day after", async () => {
    const date = Date.now();
    const dueDay = new Date(date + 3 * DAY).setHours(0, 0, 0, 0);
    await sell({ date, dueDate: dueDay });
    const onDueDay = await getReceivablesAgeing(db, businessId, { asOf: dueDay + 12 * 3_600_000 });
    expect(onDueDay.rows[0]).toMatchObject({ balance: 200000, overdue: 0 });
    // Ali's 15 credit days would say "not overdue" for another 11 days; the bill says otherwise.
    const dayAfter = await getReceivablesAgeing(db, businessId, { asOf: dueDay + DAY + 60_000 });
    expect(dayAfter.rows[0]).toMatchObject({ overdue: 200000, dueForReminder: true });
  });
});
