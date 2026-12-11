import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { accounts, businesses, items, parties, purchases, sales, warehouses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createPurchase } from "./create-purchase";
import { createSale } from "./create-sale";
import { getPurchaseDetail } from "./get-purchase-detail";
import { getCostPosition } from "../costing/stock-cost";
import { getPartyBalance } from "../ledger/get-party-balance";
import { checkBooks } from "../books/post-history";
import { peekDocumentNumber } from "../numbering/next-document-number";
import { createPurchaseReturn } from "../returns/create-purchase-return";
import { getReturnablePurchase } from "../returns/get-returnable-purchase";

const DAY = 86_400_000;

describe("bill date, purchase discount and notes, next invoice number (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let soap: string;
  let millsId: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "retail" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" })).id;
    soap = (await insertRow(db, items, { businessId, name: "Soap", salePrice: 15000 })).id;
    millsId = (await insertRow(db, parties, { businessId, name: "Mills", type: "supplier" })).id;
  });

  const buy = (over: Record<string, unknown> = {}) =>
    createPurchase(
      db,
      { businessId, warehouseId },
      { partyId: millsId, date: Date.now(), items: [{ itemId: soap, qty: 10, unitCost: 100 }], ...over },
    );
  const sell = (date: number) =>
    createSale(
      db,
      { businessId, warehouseId, cashAccountId: cashId },
      {
        partyId: null,
        date,
        channel: "invoice",
        items: [{ itemId: soap, qty: 1, unitPrice: 150 }],
        payments: [{ accountId: cashId, amount: 150 }],
      },
    );

  it("a purchase discount lowers what's owed and what the stock cost; it and the notes are saved; the books balance", async () => {
    const purchase = await buy({ discountFlat: 100, notes: "  Eid offer  " });
    expect(purchase).toMatchObject({ total: 90000, discount: 10000, notes: "Eid offer" });
    expect(await getPartyBalance(db, { businessId, partyId: millsId })).toBe(-90000);
    expect(await getCostPosition(db, businessId, soap)).toEqual({ qty: 10, value: 90000 });
    expect(await getPurchaseDetail(db, { businessId, purchaseId: purchase.id })).toMatchObject({
      discount: 10000,
      notes: "Eid offer",
    });
    expect(await checkBooks(db, businessId)).toEqual([]);
    // A percent works the same way; no discount stores 0 and no notes.
    expect(await buy({ discountPercent: 10 })).toMatchObject({ total: 90000, discount: 10000 });
    expect(await buy()).toMatchObject({ total: 100000, discount: 0, notes: null });
  });

  it("extra charges on a purchase are owed with the bill and go into the stock's cost, spread by value", async () => {
    const oil = (await insertRow(db, items, { businessId, name: "Oil", salePrice: 50000 })).id;
    const purchase = await buy({
      items: [
        { itemId: soap, qty: 10, unitCost: 100 },
        { itemId: oil, qty: 2, unitCost: 500 },
      ],
      charges: 300,
      chargesLabel: " Cartage ",
    });
    // 1,000 + 1,000 of goods + 300 cartage = 2,300 owed.
    expect(purchase).toMatchObject({ total: 230000, charges: 30000, chargesLabel: "Cartage" });
    expect(await getPartyBalance(db, { businessId, partyId: millsId })).toBe(-230000);
    // Each line's share is by value: 150 each, so the stock went in at 1,150 per line.
    expect(await getCostPosition(db, businessId, soap)).toEqual({ qty: 10, value: 115000 });
    expect(await getCostPosition(db, businessId, oil)).toEqual({ qty: 2, value: 115000 });
    expect(await getPurchaseDetail(db, { businessId, purchaseId: purchase.id })).toMatchObject({
      charges: 30000,
      chargesLabel: "Cartage",
    });
    expect(await checkBooks(db, businessId)).toEqual([]);

    // Returning goods gets back their price from the supplier, not the cartage (it stays in the remaining stock's cost).
    const line = (await getReturnablePurchase(db, businessId, purchase.id))!.lines.find((l) => l.itemId === soap)!;
    const ret = await createPurchaseReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId },
      {
        purchaseId: purchase.id,
        date: Date.now(),
        refundMethod: "khata",
        lines: [{ purchaseItemId: line.purchaseItemId, qty: 5 }],
      },
    );
    expect(ret.total).toBe(50000);
    expect(await getCostPosition(db, businessId, soap)).toEqual({ qty: 5, value: 65000 });
    expect(await checkBooks(db, businessId)).toEqual([]);
  });

  it("charges on a bill of free goods are spread by quantity, so the books still balance; a name alone saves nothing", async () => {
    await buy({ items: [{ itemId: soap, qty: 4, unitCost: 0 }], charges: 100 });
    expect(await getCostPosition(db, businessId, soap)).toEqual({ qty: 4, value: 10000 });
    expect(await checkBooks(db, businessId)).toEqual([]);
    expect(await buy({ chargesLabel: "Cartage" })).toMatchObject({ charges: 0, chargesLabel: null, total: 100000 });
  });

  it("an older date is fine on both bills; a future one is refused and nothing is saved", async () => {
    const yesterday = Date.now() - DAY;
    expect((await buy({ date: yesterday })).date).toBe(yesterday);
    expect((await sell(yesterday)).date).toBe(yesterday);
    await expect(buy({ date: Date.now() + DAY })).rejects.toThrow("can't be dated in the future");
    await expect(sell(Date.now() + DAY)).rejects.toThrow("can't be dated in the future");
    expect(await db.select().from(purchases)).toHaveLength(1);
    expect(await db.select().from(sales)).toHaveLength(1);
  });

  it("the next invoice number is only a preview: looking never uses a number up", async () => {
    const first = await peekDocumentNumber(db, { businessId, docType: "sale" });
    expect(await peekDocumentNumber(db, { businessId, docType: "sale" })).toBe(first);
    const sale = await sell(Date.now());
    expect(sale.invoiceNumber).toBe(first);
    const next = await peekDocumentNumber(db, { businessId, docType: "sale" });
    expect(next).not.toBe(first);
    const [saved] = await db.select().from(sales).where(eq(sales.id, sale.id));
    expect(saved!.invoiceNumber).toBe(first);
  });
});
