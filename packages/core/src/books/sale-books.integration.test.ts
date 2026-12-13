import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, warehouses, items, parties, accounts, journalEntries } from "@business-suite/db/schema";
import { booked } from "../test-utils/books";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createPurchase } from "../invoice/create-purchase";
import { createSale } from "../invoice/create-sale";
import { recordSalePayment } from "../invoice/record-sale-payment";
import { voidSale } from "../invoice/void-sale";
import { replaceSale } from "../invoice/replace-sale";
import { updateTaxSettings } from "../tax/tax-types";

describe("sales in the books (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let aliId: string;
  let soapId: string;
  const saleDate = Date.UTC(2026, 10, 1);

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" })).id;
    aliId = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" })).id;
    soapId = (await insertRow(db, items, { businessId, name: "Soap", salePrice: 15000 })).id;
    const supplier = (await insertRow(db, parties, { businessId, name: "Distributor", type: "supplier" })).id;
    await createPurchase(
      db,
      { businessId, warehouseId },
      { partyId: supplier, date: saleDate, items: [{ itemId: soapId, qty: 10, unitCost: 100 }] },
    );
    await updateTaxSettings(db, businessId, { salesTaxEnabled: true, pricesIncludeTax: false });
  });

  /** Two soaps at Rs 150 + 18% = Rs 354, Rs `paid` in cash now. */
  const sell = (partyId: string | null, paid: number) =>
    createSale(
      db,
      { businessId, warehouseId, amountReceived: paid, receivingAccountId: cashId },
      { partyId, date: saleDate, channel: "invoice", items: [{ itemId: soapId, qty: 2, unitPrice: 150 }] },
    );

  it("a khata sale part-paid: cash, what Ali owes, sales, tax collected and the cost of the goods", async () => {
    const sale = await sell(aliId, 100);
    expect(await booked(db, "sale", sale.id)).toEqual({
      byAccount: {
        "Cash In Hand": 10000,
        "Customers owe you": 25400,
        Sales: -30000,
        "Sales tax collected": -5400,
        "Cost of goods sold": 20000,
        Stock: -20000,
      },
      dates: [saleDate],
    });

    // Collected later, dated the day it came in.
    const paidOn = Date.UTC(2026, 10, 5);
    await recordSalePayment(db, { businessId }, { saleId: sale.id, amount: 50, accountId: cashId, date: paidOn });
    expect(await booked(db, "sale_payment", sale.id)).toEqual({
      byAccount: { "Cash In Hand": 5000, "Customers owe you": -5000 },
      dates: [paidOn],
    });
  });

  it("a walk-in paid in full: no one owes anything", async () => {
    const sale = await sell(null, 354);
    expect((await booked(db, "sale", sale.id)).byAccount).toEqual({
      "Cash In Hand": 35400,
      Sales: -30000,
      "Sales tax collected": -5400,
      "Cost of goods sold": 20000,
      Stock: -20000,
    });
  });

  it("a delete mirrors the sale and its payments, each on its own date; the sale's effect nets to zero", async () => {
    const sale = await sell(aliId, 100);
    await recordSalePayment(db, { businessId }, { saleId: sale.id, amount: 50, accountId: cashId, date: saleDate });
    await voidSale(db, { businessId }, sale.id);

    // Dated like what it undoes, so the bill leaves the reports of its own day.
    const mirror = await booked(db, "reversal", sale.id);
    expect(mirror.dates).toEqual([saleDate]);
    const original = await booked(db, "sale", sale.id);
    const payment = await booked(db, "sale_payment", sale.id);
    for (const [name, amount] of Object.entries(original.byAccount)) {
      expect(amount + (payment.byAccount[name] ?? 0) + (mirror.byAccount[name] ?? 0)).toBe(0);
    }
    const mirrors = await db.select().from(journalEntries).where(eq(journalEntries.refType, "reversal"));
    expect(mirrors.map((m) => m.reversesId).every(Boolean)).toBe(true);
    expect(mirrors).toHaveLength(2);
  });

  it("an edited sale: the old one mirrored, the new one posted", async () => {
    const sale = await sell(aliId, 0);
    const edited = await replaceSale(db, { businessId, warehouseId }, sale.id, {
      partyId: aliId,
      date: saleDate,
      channel: "invoice",
      items: [{ itemId: soapId, qty: 1, unitPrice: 150 }],
    });
    expect((await booked(db, "reversal", sale.id)).byAccount).toEqual({
      "Customers owe you": -35400,
      Sales: 30000,
      "Sales tax collected": 5400,
      "Cost of goods sold": -20000,
      Stock: 20000,
    });
    expect((await booked(db, "sale", edited.id)).byAccount).toMatchObject({ "Customers owe you": 17700, Sales: -15000 });
  });
});
