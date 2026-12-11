import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties, accounts, saleReturns } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "../invoice/create-sale";
import { enableSalesTax } from "../test-utils/sales-tax";
import { createPurchase } from "../invoice/create-purchase";
import { voidSale } from "../invoice/void-sale";
import { getCostPosition } from "../costing/stock-cost";
import { getStockLevel } from "../inventory/get-stock-level";
import { getPartyBalance } from "../ledger/get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";
import { createSaleReturn, type CreateSaleReturnContext } from "./create-sale-return";
import { getReturnableSale } from "./get-returnable-sale";
import { billShares } from "./line-share";
import { insertRow } from "../lib/db";

describe("sale returns (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let cupId: string;
  let plateId: string;
  let customerId: string;
  let ctx: CreateSaleReturnContext;
  const now = Date.now();

  /** Cup: 10 @ Rs 100 cost; Plate: 10 @ Rs 50 cost. */
  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" }))!.id;
    cupId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 20000 }))!.id;
    plateId = (await insertRow(db, items, { businessId, name: "Plate", salePrice: 9000 }))!.id;
    customerId = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" }))!.id;
    const supplier = (await insertRow(db, parties, { businessId, name: "Supplier", type: "supplier" }))!.id;
    await createPurchase(
      db,
      { businessId, warehouseId },
      {
        partyId: supplier,
        date: now,
        items: [
          { itemId: cupId, qty: 10, unitCost: 100 },
          { itemId: plateId, qty: 10, unitCost: 50 },
        ],
      },
    );
    ctx = { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: false };
  });

  /** Walk-in cash sale: 3 cups @ 200 + 2 plates @ 90 = 780, 10% off, 5% tax on top → 737.10. */
  const cashSale = async () => {
    await enableSalesTax(db, businessId, 5);
    return createSale(
      db,
      { businessId, warehouseId, amountReceived: 10_000, receivingAccountId: cashId },
      {
        partyId: null,
        date: now,
        channel: "invoice",
        discountPercent: 10,
        items: [
          { itemId: cupId, qty: 3, unitPrice: 200 },
          { itemId: plateId, qty: 2, unitPrice: 90 },
        ],
      },
    );
  };
  const lineOf = async (saleId: string, itemId: string) => (await getReturnableSale(db, businessId, saleId))!.lines.find((l) => l.itemId === itemId)!;

  it("a full return refunds exactly what was paid, restocks at the original cost and puts the cash back", async () => {
    const sale = await cashSale();
    expect(sale.total).toBe(73710);
    const stockBefore = await getCostPosition(db, businessId, cupId);
    const cashBefore = await getAccountBalance(db, { businessId, accountId: cashId });

    const ret = await createSaleReturn(db, ctx, {
      saleId: sale.id,
      date: now,
      refundMethod: "cash",
      lines: [
        { saleItemId: (await lineOf(sale.id, cupId)).saleItemId, qty: 3, restock: true },
        { saleItemId: (await lineOf(sale.id, plateId)).saleItemId, qty: 2, restock: true },
      ],
    });

    expect(ret).toMatchObject({ returnNumber: "SR-A-000001", total: 73710, refundMethod: "cash" });
    expect(await getCostPosition(db, businessId, cupId)).toEqual({ qty: stockBefore.qty + 3, value: stockBefore.value + 30000 });
    expect(await getAccountBalance(db, { businessId, accountId: cashId })).toBe(cashBefore - 73710);
    expect((await getReturnableSale(db, businessId, sale.id))!.lines.every((l) => l.remainingQty === 0)).toBe(true);
  });

  it("partial returns never exceed what was sold, and the last units take exactly what's left", async () => {
    const sale = await cashSale();
    const cup = await lineOf(sale.id, cupId);
    const first = await createSaleReturn(db, ctx, {
      saleId: sale.id,
      date: now,
      refundMethod: "cash",
      lines: [{ saleItemId: cup.saleItemId, qty: 1, restock: true }],
    });
    await expect(
      createSaleReturn(db, ctx, { saleId: sale.id, date: now, refundMethod: "cash", lines: [{ saleItemId: cup.saleItemId, qty: 3, restock: true }] }),
    ).rejects.toThrow("Only 2 of Cup can still be returned");
    const second = await createSaleReturn(db, ctx, {
      saleId: sale.id,
      date: now,
      refundMethod: "cash",
      lines: [{ saleItemId: cup.saleItemId, qty: 2, restock: true }],
    });
    expect(first.total + second.total).toBe(cup.billAmount);
    expect(second.returnNumber).toBe("SR-A-000002");
  });

  it("damaged goods are refunded but don't come back into stock", async () => {
    const sale = await cashSale();
    const before = await getStockLevel(db, { businessId, warehouseId, itemId: cupId });
    await createSaleReturn(db, ctx, {
      saleId: sale.id,
      date: now,
      refundMethod: "cash",
      lines: [{ saleItemId: (await lineOf(sale.id, cupId)).saleItemId, qty: 1, restock: false }],
    });
    expect(await getStockLevel(db, { businessId, warehouseId, itemId: cupId })).toBe(before);
  });

  it("an unpaid credit sale is refunded to the khata, not in cash", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId },
      { partyId: customerId, date: now, channel: "invoice", items: [{ itemId: cupId, qty: 2, unitPrice: 200 }] },
    );
    const line = await lineOf(sale.id, cupId);
    await expect(
      createSaleReturn(db, ctx, {
        saleId: sale.id,
        date: now,
        refundMethod: "cash",
        lines: [{ saleItemId: line.saleItemId, qty: 1, restock: true }],
      }),
    ).rejects.toThrow("refund it to the customer's khata");
    await createSaleReturn(db, ctx, {
      saleId: sale.id,
      date: now,
      refundMethod: "khata",
      lines: [{ saleItemId: line.saleItemId, qty: 1, restock: true }],
    });
    expect(await getPartyBalance(db, { businessId, partyId: customerId })).toBe(20000);
  });

  it("caps a cash refund at what was paid on the sale", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, amountReceived: 100, receivingAccountId: cashId },
      { partyId: customerId, date: now, channel: "invoice", items: [{ itemId: cupId, qty: 2, unitPrice: 200 }] },
    );
    const line = await lineOf(sale.id, cupId);
    await expect(
      createSaleReturn(db, ctx, {
        saleId: sale.id,
        date: now,
        refundMethod: "cash",
        lines: [{ saleItemId: line.saleItemId, qty: 2, restock: true }],
      }),
    ).rejects.toThrow("Only Rs 100");
    expect((await getReturnableSale(db, businessId, sale.id))!.cashRefundCap).toBe(10000);
  });

  it("refuses voided sales, lines listed twice, other businesses' sales — and a refused return uses no number", async () => {
    const sale = await cashSale();
    const cup = await lineOf(sale.id, cupId);
    await expect(
      createSaleReturn(db, ctx, {
        saleId: sale.id,
        date: now,
        refundMethod: "cash",
        lines: [
          { saleItemId: cup.saleItemId, qty: 1, restock: true },
          { saleItemId: cup.saleItemId, qty: 1, restock: true },
        ],
      }),
    ).rejects.toThrow("listed twice");
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "other" }))!.id;
    await expect(
      createSaleReturn(
        db,
        { ...ctx, businessId: other },
        { saleId: sale.id, date: now, refundMethod: "cash", lines: [{ saleItemId: cup.saleItemId, qty: 1, restock: true }] },
      ),
    ).rejects.toThrow("Sale not found");

    const voided = await cashSale();
    await voidSale(db, { businessId }, voided.id);
    await expect(getReturnableSale(db, businessId, voided.id)).rejects.toThrow("voided");

    const ok = await createSaleReturn(db, ctx, {
      saleId: sale.id,
      date: now,
      refundMethod: "cash",
      lines: [{ saleItemId: cup.saleItemId, qty: 1, restock: true }],
    });
    expect(ok.returnNumber).toBe("SR-A-000001");
  });

  it("returns without the bill need permission, use the given price, restock at today's average and need a customer for khata", async () => {
    const line = { itemId: cupId, qty: 2, unitRefund: 150, restock: true };
    await expect(createSaleReturn(db, ctx, { date: now, refundMethod: "cash", lines: [line] })).rejects.toThrow("owner's permission");
    const allowed = { ...ctx, allowWithoutReceipt: true };
    await expect(createSaleReturn(db, allowed, { date: now, refundMethod: "khata", lines: [line] })).rejects.toThrow("Choose a customer");

    const before = await getCostPosition(db, businessId, cupId);
    const ret = await createSaleReturn(db, allowed, { partyId: customerId, date: now, refundMethod: "khata", lines: [line] });
    expect(ret).toMatchObject({ saleId: null, total: 30000 });
    expect(await getCostPosition(db, businessId, cupId)).toEqual({ qty: before.qty + 2, value: before.value + 20000 });
    expect(await getPartyBalance(db, { businessId, partyId: customerId })).toBe(-30000);
    expect(await db.select().from(saleReturns)).toHaveLength(1);
  });
});

describe("billShares", () => {
  it("splits a discounted/taxed bill into whole paisa that add up to the exact total", async () => {
    const shares = billShares([33333, 33333, 33334], 100000, 73710);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(73710);
    expect(billShares([100, 200], 0, 0)).toEqual([0, 0]);
  });
});
