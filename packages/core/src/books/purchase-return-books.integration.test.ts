import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, warehouses, items, parties, accounts, saleItems, purchaseItems } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { booked } from "../test-utils/books";
import { insertRow } from "../lib/db";
import { createPurchase } from "../invoice/create-purchase";
import { createSale } from "../invoice/create-sale";
import { createSaleReturn } from "../returns/create-sale-return";
import { createPurchaseReturn } from "../returns/create-purchase-return";
import { updateTaxSettings } from "../tax/tax-types";

describe("purchases and returns in the books (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let aliId: string;
  let supplierId: string;
  let soapId: string;
  const date = Date.UTC(2026, 10, 1);

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" })).id;
    aliId = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" })).id;
    supplierId = (await insertRow(db, parties, { businessId, name: "Distributor", type: "supplier" })).id;
    soapId = (await insertRow(db, items, { businessId, name: "Soap", salePrice: 15000 })).id;
    await updateTaxSettings(db, businessId, { salesTaxEnabled: true, pricesIncludeTax: false });
  });

  /** 10 soaps at Rs 100 + 18% from the distributor, Rs `paid` paid now. */
  const buy = (paid = 0) =>
    createPurchase(
      db,
      { businessId, warehouseId, amountPaid: paid, payingAccountId: cashId },
      { partyId: supplierId, date, items: [{ itemId: soapId, qty: 10, unitCost: 100 }] },
    );
  /** Two soaps at Rs 150 + 18% (Rs 177 each) to Ali on his khata. */
  const sellTwo = () =>
    createSale(db, { businessId, warehouseId }, { partyId: aliId, date, channel: "invoice", items: [{ itemId: soapId, qty: 2, unitPrice: 150 }] });

  it("a purchase: stock without the tax, the tax to claim back, what's owed and paid", async () => {
    const p = await buy(500);
    expect(await booked(db, "purchase", p.id)).toEqual({
      byAccount: { Stock: 100000, "Sales tax paid on purchases": 18000, "You owe suppliers": -68000, "Cash In Hand": -50000 },
      dates: [date],
    });
  });

  it("goods bought while stock is below zero: the stock value restarts, the gap corrects the cost of goods sold", async () => {
    await updateTaxSettings(db, businessId, { salesTaxEnabled: false, pricesIncludeTax: false });
    await createSale(
      db,
      { businessId, warehouseId, amountReceived: 300, receivingAccountId: cashId },
      { partyId: null, date, channel: "pos", items: [{ itemId: soapId, qty: 2, unitPrice: 150 }] },
    );
    const p = await buy();
    // 10 in, 2 already sold with no cost known: 8 left at Rs 100; the Rs 200 for the 2 sold is their cost.
    expect((await booked(db, "purchase", p.id)).byAccount).toEqual({ Stock: 80000, "Cost of goods sold": 20000, "You owe suppliers": -100000 });
  });

  it("sale returns: sales and tax come back; restocked goods leave the cost of goods sold, damaged ones don't", async () => {
    await buy();
    const sale = await sellTwo();
    const [line] = await db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
    const back = (restock: boolean, refundMethod: "khata" | "cash") =>
      createSaleReturn(
        db,
        { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: false },
        { saleId: sale.id, date, refundMethod, lines: [{ saleItemId: line!.id, qty: 1, restock }] },
      );

    const shelf = await back(true, "khata");
    expect((await booked(db, "sale_return", shelf.id)).byAccount).toEqual({
      Sales: 15000,
      "Sales tax collected": 2700,
      "Customers owe you": -17700,
      Stock: 10000,
      "Cost of goods sold": -10000,
    });
    const damaged = await back(false, "khata");
    expect((await booked(db, "sale_return", damaged.id)).byAccount).toEqual({
      Sales: 15000,
      "Sales tax collected": 2700,
      "Customers owe you": -17700,
    });
  });

  it("an exchange: the credit is owed to the customer until the next sale uses it", async () => {
    await buy();
    const sale = await createSale(
      db,
      { businessId, warehouseId, amountReceived: 354, receivingAccountId: cashId },
      { partyId: null, date, channel: "pos", items: [{ itemId: soapId, qty: 2, unitPrice: 150 }] },
    );
    const [line] = await db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
    const ret = await createSaleReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: false },
      { saleId: sale.id, date, refundMethod: "exchange", lines: [{ saleItemId: line!.id, qty: 1, restock: true }] },
    );
    expect((await booked(db, "sale_return", ret.id)).byAccount).toMatchObject({ "Customers' exchange credit": -17700 });
    const next = await createSale(
      db,
      { businessId, warehouseId },
      { partyId: null, date, channel: "pos", exchangeReturnId: ret.id, items: [{ itemId: soapId, qty: 1, unitPrice: 150 }] },
    );
    expect((await booked(db, "sale", next.id)).byAccount).toMatchObject({
      "Customers' exchange credit": 17700,
      Sales: -15000,
      "Sales tax collected": -2700,
    });
  });

  it("a purchase return: stock out without the tax, the tax claimed on it given back, owed less", async () => {
    const p = await buy();
    const [line] = await db.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, p.id));
    const ret = await createPurchaseReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId },
      { purchaseId: p.id, date, refundMethod: "khata", lines: [{ purchaseItemId: line!.id, qty: 4 }] },
    );
    expect(await booked(db, "purchase_return", ret.id)).toEqual({
      byAccount: { Stock: -40000, "Sales tax paid on purchases": -7200, "You owe suppliers": 47200 },
      dates: [date],
    });
  });
});
