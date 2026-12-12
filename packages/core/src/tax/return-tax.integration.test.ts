import { describe, it, expect, beforeEach } from "vitest";
import { asc, eq, sum } from "drizzle-orm";
import {
  businesses,
  warehouses,
  items,
  parties,
  accounts,
  sales,
  saleItems,
  saleReturnItems,
  purchaseItems,
  purchaseReturnItems,
  stockLedger,
} from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createSale } from "../invoice/create-sale";
import { createPurchase } from "../invoice/create-purchase";
import { updateItem } from "../inventory/update-item";
import { createSaleReturn, type CreateSaleReturnContext } from "../returns/create-sale-return";
import { createPurchaseReturn } from "../returns/create-purchase-return";
import { getSaleReturnDetail } from "../returns/get-sale-return-detail";
import { getPurchaseReturnDetail } from "../returns/get-purchase-return-detail";
import { listTaxTypes, updateTaxSettings } from "./tax-types";

describe("sales tax on returns (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let customerId: string;
  let supplierId: string;
  let soapId: string;
  let oilId: string;
  let ctx: CreateSaleReturnContext;
  const now = Date.now();

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    const cashAccountId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" })).id;
    customerId = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" })).id;
    supplierId = (await insertRow(db, parties, { businessId, name: "Distributor", type: "supplier" })).id;
    soapId = (await insertRow(db, items, { businessId, name: "Soap", salePrice: 10000 })).id;
    oilId = (await insertRow(db, items, { businessId, name: "Cooking oil", salePrice: 59000 })).id;
    ctx = { businessId, warehouseId, cashAccountId, allowWithoutReceipt: true };
  });

  /** Tax on top; soap at the default 18%, oil's tax already paid by its maker. */
  async function taxOnTop() {
    await updateTaxSettings(db, businessId, { salesTaxEnabled: true, pricesIncludeTax: false });
    const printed = (await listTaxTypes(db, { businessId })).find((t) => t.name === "Already in printed price")!.id;
    await updateItem(db, { businessId }, oilId, { name: "Cooking oil", salePrice: 590, taxTypeId: printed });
  }
  const returnLines = (returnId: string) =>
    db.select().from(saleReturnItems).where(eq(saleReturnItems.returnId, returnId)).orderBy(asc(saleReturnItems.position));
  const stockValue = async (itemId: string) =>
    Number(
      (
        await db
          .select({ v: sum(stockLedger.valueDelta) })
          .from(stockLedger)
          .where(eq(stockLedger.itemId, itemId))
      )[0]?.v ?? 0,
    );

  it("a sale return refunds each line's own amount and gives back its own tax, adding up exactly", async () => {
    await taxOnTop();
    const sale = await createSale(
      db,
      { businessId, warehouseId },
      {
        partyId: customerId,
        date: now,
        channel: "invoice",
        discountFlat: 10,
        items: [
          { itemId: soapId, qty: 3, unitPrice: 100 },
          { itemId: oilId, qty: 1, unitPrice: 590 },
        ],
      },
    );
    const [soap, oil] = await db.select().from(saleItems).where(eq(saleItems.saleId, sale.id)).orderBy(asc(saleItems.position));
    // Rs 10 off spread by share (Rs 3.37 on soap): soap Rs 296.63 + 18% = Rs 350.02; oil carries no tax.
    expect([soap!.amount, soap!.tax, oil!.amount, oil!.tax]).toEqual([35002, 5339, 58337, 0]);

    const giveBack = (lines: { saleItemId: string; qty: number }[]) =>
      createSaleReturn(db, ctx, {
        saleId: sale.id,
        date: now,
        refundMethod: "khata",
        lines: lines.map((l) => ({ ...l, restock: false })),
      });
    const first = await giveBack([{ saleItemId: soap!.id, qty: 1 }]);
    expect(first).toMatchObject({ total: 11667, tax: 1780 });
    const rest = await giveBack([
      { saleItemId: soap!.id, qty: 2 },
      { saleItemId: oil!.id, qty: 1 },
    ]);
    expect((await returnLines(rest.id)).map((l) => [l.refund, l.tax])).toEqual([
      [23335, 3559],
      [58337, 0],
    ]);
    // Everything back: exactly the bill's total and its tax, not a paisa more or less.
    expect(first.total + rest.total).toBe(sale.total);
    expect(first.tax + rest.tax).toBe(sale.tax);
  });

  it("a bill saved before per-line tax still refunds its share of the total, with no tax", async () => {
    const old = await insertRow(db, sales, {
      businessId,
      invoiceNumber: "INV-OLD",
      partyId: customerId,
      date: now,
      subtotal: 30000,
      tax: 1500,
      total: 31500,
    });
    const line = await insertRow(db, saleItems, {
      saleId: old.id,
      itemId: oilId,
      position: 1,
      qty: 2,
      unitPrice: 10000,
      lineTotal: 20000,
    });
    await insertRow(db, saleItems, { saleId: old.id, itemId: soapId, position: 0, qty: 1, unitPrice: 10000, lineTotal: 10000 });
    const ret = await createSaleReturn(db, ctx, {
      saleId: old.id,
      date: now,
      refundMethod: "khata",
      lines: [{ saleItemId: line.id, qty: 2, restock: false }],
    });
    expect(ret).toMatchObject({ total: 21000, tax: 0 });
  });

  it("a return without the bill holds the item's tax inside the agreed refund", async () => {
    await taxOnTop();
    const ret = await createSaleReturn(db, ctx, {
      date: now,
      refundMethod: "cash",
      lines: [
        { itemId: soapId, qty: 2, unitRefund: 118, restock: false },
        { itemId: oilId, qty: 1, unitRefund: 590, restock: false },
      ],
    });
    expect(ret).toMatchObject({ total: 82600, tax: 3600 });
    expect((await returnLines(ret.id)).map((l) => [l.refund, l.tax])).toEqual([
      [23600, 3600],
      [59000, 0],
    ]);
  });

  it("a shop without sales tax: returns carry no tax", async () => {
    const ret = await createSaleReturn(db, ctx, {
      date: now,
      refundMethod: "cash",
      lines: [{ itemId: soapId, qty: 1, unitRefund: 118, restock: false }],
    });
    expect(ret).toMatchObject({ total: 11800, tax: 0 });
  });

  it("a purchase return gets the tax back from the supplier, and the stock leaves at its cost without tax", async () => {
    await taxOnTop();
    const p = await createPurchase(
      db,
      { businessId, warehouseId },
      { partyId: supplierId, date: now, pricesIncludeTax: false, items: [{ itemId: soapId, qty: 10, unitCost: 100 }] },
    );
    const [line] = await db.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, p.id));
    expect(await stockValue(soapId)).toBe(100000);

    const send = (qty: number) =>
      createPurchaseReturn(
        db,
        { businessId, warehouseId, cashAccountId: ctx.cashAccountId },
        { purchaseId: p.id, date: now, refundMethod: "khata", lines: [{ purchaseItemId: line!.id, qty }] },
      );
    expect(await send(4)).toMatchObject({ total: 47200, tax: 7200 });
    expect(await stockValue(soapId)).toBe(60000);
    const rest = await send(6);
    expect(rest).toMatchObject({ total: 70800, tax: 10800 });
    expect(await stockValue(soapId)).toBe(0);
    const [returned] = await db.select().from(purchaseReturnItems).where(eq(purchaseReturnItems.returnId, rest.id));
    expect([returned!.amount, returned!.tax]).toEqual([70800, 10800]);
  });

  it("a purchase return without the bill takes the tax out of the agreed amount", async () => {
    await taxOnTop();
    await createPurchase(
      db,
      { businessId, warehouseId },
      { partyId: supplierId, date: now, pricesIncludeTax: false, items: [{ itemId: soapId, qty: 10, unitCost: 100 }] },
    );
    const ret = await createPurchaseReturn(
      db,
      { businessId, warehouseId, cashAccountId: ctx.cashAccountId },
      { partyId: supplierId, date: now, refundMethod: "khata", lines: [{ itemId: soapId, qty: 2, unitCost: 118 }] },
    );
    expect(ret).toMatchObject({ total: 23600, tax: 3600 });
    expect(await stockValue(soapId)).toBe(80000);
  });

  it("a credit or debit note's detail carries each line's tax, rate and kind, so the note prints its tax", async () => {
    await taxOnTop();
    const sale = await createSale(
      db,
      { businessId, warehouseId },
      {
        partyId: customerId,
        date: now,
        channel: "invoice",
        items: [
          { itemId: soapId, qty: 1, unitPrice: 100 },
          { itemId: oilId, qty: 1, unitPrice: 590 },
        ],
      },
    );
    const lines = await db.select().from(saleItems).where(eq(saleItems.saleId, sale.id)).orderBy(asc(saleItems.position));
    const back = await createSaleReturn(db, ctx, {
      saleId: sale.id,
      date: now,
      refundMethod: "khata",
      lines: lines.map((l) => ({ saleItemId: l.id, qty: 1, restock: false })),
    });
    expect(await getSaleReturnDetail(db, { businessId, returnId: back.id })).toMatchObject({
      tax: 1800,
      pricesIncludeTax: false,
      lines: [
        { itemName: "Soap", refund: 11800, tax: 1800, taxRate: 1800, taxKind: "charged" },
        { itemName: "Cooking oil", refund: 59000, tax: 0, taxKind: "paid_before" },
      ],
    });
    // Without the bill there is no line rate to show: the note prints one Tax row.
    const loose = await createSaleReturn(db, ctx, {
      date: now,
      refundMethod: "cash",
      lines: [{ itemId: soapId, qty: 1, unitRefund: 118, restock: false }],
    });
    expect(await getSaleReturnDetail(db, { businessId, returnId: loose.id })).toMatchObject({
      tax: 1800,
      pricesIncludeTax: null,
      lines: [{ tax: 1800, taxRate: null, taxKind: null }],
    });

    const p = await createPurchase(
      db,
      { businessId, warehouseId },
      { partyId: supplierId, date: now, pricesIncludeTax: false, items: [{ itemId: soapId, qty: 10, unitCost: 100 }] },
    );
    const [bought] = await db.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, p.id));
    const sent = await createPurchaseReturn(
      db,
      { businessId, warehouseId, cashAccountId: ctx.cashAccountId },
      { purchaseId: p.id, date: now, refundMethod: "khata", lines: [{ purchaseItemId: bought!.id, qty: 1 }] },
    );
    expect(await getPurchaseReturnDetail(db, { businessId, returnId: sent.id })).toMatchObject({
      tax: 1800,
      pricesIncludeTax: false,
      lines: [{ amount: 11800, tax: 1800, taxRate: 1800, taxKind: "charged" }],
    });
  });
});
