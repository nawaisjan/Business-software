import { describe, it, expect, beforeEach } from "vitest";
import { sql, eq } from "drizzle-orm";
import { businesses, warehouses, accounts, auditLog, journalEntries } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { busyDay } from "../test-utils/busy-day";
import { insertRow } from "../lib/db";
import { createItem } from "../inventory/create-item";
import { createSale } from "../invoice/create-sale";
import { voidSale } from "../invoice/void-sale";
import { createParty } from "../ledger/create-party";
import { recordPartyPayment } from "../ledger/record-party-payment";
import { getBalanceSheet, getProfitAndLoss } from "./statements";
import {
  getAccountMovements,
  getAllTransactions,
  getDiscounts,
  getPartyTotals,
  getStockMovement,
  getVoidsAndReturns,
} from "./more-reports";

const now = Date.now();
const all = { start: 0, end: now + 60_000 };
const byName = (rows: { name: string; amounts: number[] }[]) => Object.fromEntries(rows.map((r) => [r.name, r.amounts[0]]));

describe("the other reports agree with the books (integration)", () => {
  it("a busy day: sales by customer = Sales, stock movement ends at Stock, loans and owner's money end at their balance sheet lines", async () => {
    const { db, businessId } = await busyDay();
    const pl = await getProfitAndLoss(db, businessId, [all]);
    const sheet = await getBalanceSheet(db, businessId, [{ asOf: all.end, yearStart: 0 }]);

    const customers = await getPartyTotals(db, businessId, "customers", [all]);
    expect(customers.reduce((s, r) => s + r.amounts[0]!, 0)).toBe(pl.sales.totals[0]);
    expect(customers.some((r) => r.partyId === null)).toBe(true); // walk-ins as one row

    const stock = await getStockMovement(db, businessId, all);
    expect(stock.reduce((s, r) => s + r.closingValue, 0)).toBe(byName(sheet.own.rows)["Stock"]);
    for (const r of stock) expect(r.closingQty).toBe(r.openingQty + r.inQty - r.outQty);

    const loans = await getAccountMovements(db, businessId, "loans", all);
    expect(loans).toEqual([
      expect.objectContaining({
        name: "Loan from Bank Alfalah",
        increase: 100000,
        decrease: 25000,
        closing: 75000,
        interest: 5000,
      }),
    ]);
    // Rs 300 repaid of which Rs 50 was interest (an expense): Rs 250 came off the loan.
    expect(byName(sheet.owe.rows)["Loan from Bank Alfalah"]).toBe(75000);

    const owner = await getAccountMovements(db, businessId, "owner", all);
    const ownerSheet = byName(sheet.owner.rows);
    for (const r of owner) expect(r.closing).toBe(ownerSheet[r.name]);

    const discounts = await getDiscounts(db, businessId, [all]);
    expect(discounts.onSettling[0]).toBe(500); // Rs 10 at settling, edited to Rs 5
    expect(discounts.fromSuppliers[0]).toBe(2500);
    expect(discounts.onBills[0]).toBeGreaterThan(0);

    const [{ entries }] = (await db
      .select({ entries: sql<number>`COUNT(*)` })
      .from(journalEntries)
      .where(eq(journalEntries.businessId, businessId))) as [{ entries: number }];
    const txns = await getAllTransactions(db, businessId, all);
    expect(txns.rows).toHaveLength(Number(entries));
    expect(txns.rows.every((r) => r.amount >= 0 && r.refType !== "reversal")).toBe(true);
    // Money entries say what they were, and an undone one keeps its kind.
    const money = txns.rows.filter((r) => r.refType === "money_entry");
    expect(money.every((r) => r.kind !== null)).toBe(true);
    expect(
      money
        .filter((r) => r.kind === "owner_out")
        .map((r) => r.reversal)
        .sort(),
    ).toEqual([false, true]);
    expect(money.find((r) => r.kind === "loan_taken")).toMatchObject({ amount: 100000, reversal: false });
    expect(txns.rows.filter((r) => r.refType !== "money_entry").every((r) => r.kind === null)).toBe(true);
  });

  describe("a small shop", () => {
    let db: Awaited<ReturnType<typeof createTestDb>>;
    let businessId: string;
    let warehouseId: string;
    let cashId: string;
    let soapId: string;
    beforeEach(async () => {
      db = await createTestDb();
      businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
      warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
      cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" })).id;
      soapId = (
        await createItem(db, { businessId, warehouseId }, { name: "Soap", salePrice: 150, purchasePrice: 100, openingStock: 20 })
      ).id;
    });

    it("a sale deleted a month later leaves its own month as if it never was; the delete shows when and who did it", async () => {
      const ali = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });
      const lastMonth = { start: now - 40 * 86_400_000, end: now - 20 * 86_400_000 };
      const thisMonth = { start: now - 86_400_000, end: now + 60_000 };
      const sale = await createSale(
        db,
        { businessId, warehouseId },
        {
          partyId: ali.id,
          date: now - 30 * 86_400_000,
          channel: "invoice",
          items: [{ itemId: soapId, qty: 2, unitPrice: 150 }],
          discountFlat: 20,
        },
      );
      await voidSale(db, { businessId }, sale.id);
      await insertRow(db, auditLog, {
        businessId,
        userName: "Sana",
        action: "sale.void",
        entityType: "sale",
        entityId: sale.id,
        summary: "Voided",
      });

      const both = [lastMonth, thisMonth];
      // The undo is dated like the bill (its month is open), so neither month counts it.
      expect(await getPartyTotals(db, businessId, "customers", both)).toEqual([]);
      const pl = await getProfitAndLoss(db, businessId, both);
      expect(pl.sales.totals).toEqual([0, 0]);
      expect((await getDiscounts(db, businessId, both)).onBills).toEqual([0, 0]);

      expect(await getVoidsAndReturns(db, businessId, thisMonth)).toEqual([
        expect.objectContaining({
          kind: "void",
          number: sale.invoiceNumber,
          partyName: "Ali",
          amount: 28000,
          byName: "Sana",
          why: null,
        }),
      ]);
      // This month only has the opening stock (the item was added today); the bill and its undo sit on the bill's day.
      expect((await getAllTransactions(db, businessId, thisMonth)).rows.map((r) => r.refType)).toEqual(["item"]);
      const old = (await getAllTransactions(db, businessId, lastMonth)).rows;
      expect(old.map((r) => [r.refType, r.reversal, r.amount])).toEqual(
        expect.arrayContaining([
          ["sale", false, 28000],
          ["sale", true, 28000],
        ]),
      );

      const stock = await getStockMovement(db, businessId, thisMonth);
      // Out 2 and back 2 on the bill's day (before the period); in: the opening stock (today).
      expect(stock).toEqual([
        expect.objectContaining({ name: "Soap", openingQty: 0, inQty: 20, outQty: 0, closingQty: 20, closingValue: 200000 }),
      ]);
    });

    it("settlement discounts and refusals", async () => {
      const ali = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 500 });
      await recordPartyPayment(
        db,
        { businessId },
        { partyId: ali.id, accountId: cashId, direction: "in", amount: 480, discount: 20, date: now },
      );
      expect((await getDiscounts(db, businessId, [{ start: 0, end: now + 1 }])).onSettling).toEqual([2000]);
      await expect(getPartyTotals(db, businessId, "friends" as never, [{ start: 0, end: 1 }])).rejects.toThrow(/can't be opened/);
      await expect(getAccountMovements(db, businessId, "loans", { start: 5, end: 1 })).rejects.toThrow(/isn't valid/);
      await expect(getStockMovement(db, businessId, [] as never)).rejects.toThrow();
    });
  });
});
