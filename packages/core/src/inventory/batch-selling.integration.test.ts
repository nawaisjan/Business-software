import { describe, it, expect, beforeEach } from "vitest";
import { and, eq } from "drizzle-orm";
import { accounts, businesses, warehouses, items, parties, saleItems, stockLedger } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createPurchase } from "../invoice/create-purchase";
import { createSale } from "../invoice/create-sale";
import { voidSale } from "../invoice/void-sale";
import { getSaleDetail } from "../invoice/get-sale-detail";
import { createSaleReturn } from "../returns/create-sale-return";
import { createPurchaseReturn } from "../returns/create-purchase-return";
import { getReturnablePurchase } from "../returns/get-returnable-purchase";
import { createTransfer } from "./stock-transfers";
import { listItemBatches, updateBatch } from "./batches";
import { getStockLevel } from "./get-stock-level";

/** Selling by batch (plans/research/batches-and-expiry.md, step 2). */
describe("selling by batch (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let supplierId: string;
  let panadolId: string;
  let customerId: string;

  const DAY = 86_400_000;
  // Bill dates can't be in the future: the shop's "today" is in October 2026.
  const today = Date.UTC(2026, 9, 15);
  // Expires end of October 2026: good through 31 October.
  const OCT_2026 = Date.UTC(2026, 9, 31);
  const MAR_2027 = Date.UTC(2027, 2, 31);
  const AUG_2027 = Date.UTC(2027, 7, 31);
  const SEP_2026 = Date.UTC(2026, 8, 30);

  const buy = (lines: { qty: number; batchNo?: string; expiresOn?: number; unitCost?: number }[], date = today - 30 * DAY) =>
    createPurchase(
      db,
      { businessId, warehouseId },
      {
        partyId: supplierId,
        date,
        items: lines.map((l) => ({
          itemId: panadolId,
          qty: l.qty,
          unitCost: l.unitCost ?? 10,
          batch: l.batchNo ? { batchNo: l.batchNo, expiresOn: l.expiresOn ?? null } : undefined,
        })),
      },
    );
  const sell = (qty: number, date = today) =>
    createSale(
      db,
      { businessId, warehouseId },
      { partyId: customerId, date, channel: "pos", items: [{ itemId: panadolId, qty, unitPrice: 60 }] },
    );
  /** What each batch has left, soonest expiry first, and the stock without a batch. */
  const left = async () => {
    const { batches, noBatchQty } = await listItemBatches(db, { businessId, itemId: panadolId });
    return { ...Object.fromEntries(batches.map((b) => [b.batchNo, b.qty])), none: noBatchQty };
  };
  const batchId = async (batchNo: string) =>
    (await listItemBatches(db, { businessId, itemId: panadolId })).batches.find((b) => b.batchNo === batchNo)!.id;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shifa Pharmacy", businessType: "retail", trackBatches: true }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" }))!.id;
    supplierId = (await insertRow(db, parties, { businessId, name: "Distributor", type: "supplier" }))!.id;
    customerId = (await insertRow(db, parties, { businessId, name: "Walk-in", type: "customer" }))!.id;
    panadolId = (await insertRow(db, items, { businessId, name: "Panadol 500mg", salePrice: 6000, hasBatch: true }))!.id;
  });

  it("a sale takes the batch that expires first, then the next", async () => {
    await buy([
      { qty: 10, batchNo: "PN2411", expiresOn: AUG_2027 },
      { qty: 4, batchNo: "PN2302", expiresOn: MAR_2027 },
    ]);
    await sell(3);
    expect(await left()).toEqual({ PN2302: 1, PN2411: 10, none: 0 });
    await sell(5);
    expect(await left()).toEqual({ PN2302: 0, PN2411: 6, none: 0 });
    expect(await getStockLevel(db, { businessId, itemId: panadolId, warehouseId })).toBe(6);
  });

  it("never sells an expired or stopped batch; skips them for good stock", async () => {
    await buy([
      { qty: 5, batchNo: "OLD", expiresOn: SEP_2026 },
      { qty: 5, batchNo: "RECALL", expiresOn: MAR_2027 },
      { qty: 5, batchNo: "GOOD", expiresOn: AUG_2027 },
    ]);
    await updateBatch(db, businessId, {
      batchId: await batchId("RECALL"),
      batchNo: "RECALL",
      expiresOn: MAR_2027,
      stopped: true,
    });
    await sell(2);
    expect(await left()).toEqual({ OLD: 5, RECALL: 5, GOOD: 3, none: 0 });
  });

  it("refuses to sell when what is left has expired, and names the item", async () => {
    await buy([
      { qty: 2, batchNo: "GOOD", expiresOn: AUG_2027 },
      { qty: 5, batchNo: "OLD", expiresOn: SEP_2026 },
    ]);
    await expect(sell(4)).rejects.toThrow("Panadol 500mg: only 2 can be sold. The rest has expired or is not for sale.");
    await sell(2);
    await expect(sell(1)).rejects.toThrow("Panadol 500mg: what is left has expired or is not for sale. It can't be sold.");
    // Nothing of the refused bills was saved.
    expect(await left()).toEqual({ GOOD: 0, OLD: 5, none: 0 });
  });

  it("stock is good through the last day of its expiry month, and expired the day after", async () => {
    await buy([{ qty: 5, batchNo: "OCT", expiresOn: OCT_2026 }]);
    await sell(1, OCT_2026 + 23 * 3_600_000);
    await expect(sell(1, OCT_2026 + DAY)).rejects.toThrow("It can't be sold.");
  });

  it("after the batches, takes the stock without a batch; past that it may go below zero as before", async () => {
    // Stock bought before the shop tracked batches has none.
    await db.update(businesses).set({ trackBatches: false }).where(eq(businesses.id, businessId));
    await buy([{ qty: 3 }]);
    await db.update(businesses).set({ trackBatches: true }).where(eq(businesses.id, businessId));
    await buy([{ qty: 2, batchNo: "PN2411", expiresOn: AUG_2027 }]);
    await sell(4);
    expect(await left()).toEqual({ PN2411: 0, none: 1 });
    await sell(3);
    expect(await left()).toEqual({ PN2411: 0, none: -2 });
  });

  it("one line across two batches costs each at the average and adds up the line's cost", async () => {
    await buy([
      { qty: 2, batchNo: "A", expiresOn: MAR_2027, unitCost: 10 },
      { qty: 2, batchNo: "B", expiresOn: AUG_2027, unitCost: 20 },
    ]);
    const sale = await sell(3);
    const rows = await db
      .select()
      .from(stockLedger)
      .where(and(eq(stockLedger.refType, "sale"), eq(stockLedger.refId, sale.id)));
    expect(rows.map((r) => r.changeQty).sort((a, b) => a - b)).toEqual([-2, -1]);
    const [line] = await db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
    // Average cost Rs 15 a strip: Rs 45 for 3.
    expect([line!.unitCost, line!.costTotal]).toEqual([1500, 4500]);
  });

  it("the bill shows each batch it left from, soonest expiry first", async () => {
    await buy([
      { qty: 2, batchNo: "PN2411", expiresOn: AUG_2027 },
      { qty: 2, batchNo: "PN2302", expiresOn: MAR_2027 },
    ]);
    const sale = await sell(3);
    const detail = await getSaleDetail(db, { businessId, saleId: sale.id });
    expect(detail!.lines[0]!.batches).toEqual([
      { batchNo: "PN2302", expiresOn: MAR_2027 },
      { batchNo: "PN2411", expiresOn: AUG_2027 },
    ]);
  });

  it("deleting the bill puts each batch back", async () => {
    await buy([
      { qty: 2, batchNo: "A", expiresOn: MAR_2027 },
      { qty: 2, batchNo: "B", expiresOn: AUG_2027 },
    ]);
    const sale = await sell(3);
    await voidSale(db, { businessId }, sale.id, { reason: "mistake" });
    expect(await left()).toEqual({ A: 2, B: 2, none: 0 });
  });

  it("a return goes back into the batches it was sold from, net of earlier returns", async () => {
    await buy([
      { qty: 2, batchNo: "A", expiresOn: MAR_2027 },
      { qty: 2, batchNo: "B", expiresOn: AUG_2027 },
    ]);
    const sale = await sell(4);
    const [line] = await db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
    const ret = (qty: number) =>
      createSaleReturn(
        db,
        { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: false },
        { saleId: sale.id, date: today, refundMethod: "khata", lines: [{ saleItemId: line!.id, qty, restock: true }] },
      );
    await ret(3);
    expect(await left()).toEqual({ A: 2, B: 1, none: 0 });
    await ret(1);
    expect(await left()).toEqual({ A: 2, B: 2, none: 0 });
  });

  it("a return without the bill comes back without a batch", async () => {
    await buy([{ qty: 2, batchNo: "A", expiresOn: MAR_2027 }]);
    await createSaleReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: true },
      { date: today, refundMethod: "cash", lines: [{ itemId: panadolId, qty: 1, unitRefund: 60, restock: true }] },
    );
    expect(await left()).toEqual({ A: 2, none: 1 });
  });

  it("goods returned to the supplier leave the batch they were bought in, even when expired", async () => {
    const good = await buy([{ qty: 5, batchNo: "GOOD", expiresOn: AUG_2027 }]);
    const old = await buy([{ qty: 4, batchNo: "OLD", expiresOn: SEP_2026 }]);
    const giveBack = async (purchaseId: string, qty: number) => {
      const [line] = (await getReturnablePurchase(db, businessId, purchaseId))!.lines;
      await createPurchaseReturn(
        db,
        { businessId, warehouseId, cashAccountId: cashId },
        { purchaseId, date: today, refundMethod: "khata", lines: [{ purchaseItemId: line!.purchaseItemId, qty }] },
      );
    };
    // From its own batch, not the one that expires first.
    await giveBack(good.id, 2);
    expect(await left()).toEqual({ OLD: 4, GOOD: 3, none: 0 });
    await giveBack(old.id, 4);
    expect(await left()).toEqual({ OLD: 0, GOOD: 3, none: 0 });
  });

  it("a transfer moves each batch's stock to the other place", async () => {
    const godownId = (await insertRow(db, warehouses, { businessId, name: "Godown" }))!.id;
    await buy([
      { qty: 2, batchNo: "A", expiresOn: MAR_2027 },
      { qty: 5, batchNo: "B", expiresOn: AUG_2027 },
    ]);
    await createTransfer(
      db,
      { businessId },
      { fromWarehouseId: warehouseId, toWarehouseId: godownId, date: today, lines: [{ itemId: panadolId, qty: 4 }] },
    );
    const at = async (place: string) => {
      const { batches } = await listItemBatches(db, { businessId, itemId: panadolId });
      const rows = await db
        .select()
        .from(stockLedger)
        .where(and(eq(stockLedger.warehouseId, place), eq(stockLedger.itemId, panadolId)));
      return Object.fromEntries(
        batches.map((b) => [b.batchNo, rows.filter((r) => r.batchId === b.id).reduce((s, r) => s + r.changeQty, 0)]),
      );
    };
    expect(await at(godownId)).toEqual({ A: 2, B: 2 });
    expect(await at(warehouseId)).toEqual({ A: 0, B: 3 });
  });

  it("items without batches, and shops not tracking them, sell as before", async () => {
    await buy([{ qty: 2, batchNo: "A", expiresOn: SEP_2026 }]);
    await db.update(businesses).set({ trackBatches: false }).where(eq(businesses.id, businessId));
    // Tracking off: no expiry check, one plain stock row.
    const sale = await sell(1);
    const rows = await db
      .select()
      .from(stockLedger)
      .where(and(eq(stockLedger.refType, "sale"), eq(stockLedger.refId, sale.id)));
    expect(rows.map((r) => [r.changeQty, r.batchId])).toEqual([[-1, null]]);
  });
});
