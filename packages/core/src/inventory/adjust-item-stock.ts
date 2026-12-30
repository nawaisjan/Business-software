import { recordStockMovement } from "../costing/stock-cost";
import { batchFor, checkBatchOf, itemsNeedingBatch } from "./batches";
import { withTransaction } from "../lib/db";
import { postStockAdjustment } from "../books/stock-adjustment";
import { markSoldAt } from "./item-branches";
import { markRemade } from "../deletions/deletions";
import { adjustItemStockSchema, type AdjustItemStockInput } from "../validation/inventory.schema";
import type { DbClient } from "@business-suite/db";
import { assertQtyFitsUnits } from "./qty-rules";

export interface AdjustItemStockContext {
  businessId: string;
}

/**
 * The single-item "Stock In / Stock Out" action: a "manual_adjustment" row with its reason
 * (damaged, count…) and note. The row is its own source document (refType "adjustment",
 * refId = its own id), so the books can link back to it.
 */
export async function adjustItemStock(db: DbClient, ctx: AdjustItemStockContext, rawInput: AdjustItemStockInput) {
  const input = adjustItemStockSchema.parse(rawInput);
  await assertQtyFitsUnits(db, ctx.businessId, [input]);
  const signedQty = input.direction === "in" ? input.qty : -input.qty;
  const id = crypto.randomUUID();

  return withTransaction(db, async (tx) => {
    const needed = await itemsNeedingBatch(tx, ctx.businessId, [input.itemId]);
    const batchId =
      input.direction === "in"
        ? await batchFor(tx, ctx.businessId, input.itemId, needed, input.batch)
        : await checkBatchOf(tx, ctx.businessId, input.itemId, needed, input.batchId);
    const { entry } = await recordStockMovement(tx, {
      id,
      businessId: ctx.businessId,
      warehouseId: input.warehouseId,
      itemId: input.itemId,
      changeQty: signedQty,
      reason: "manual_adjustment",
      refType: "adjustment",
      refId: id,
      adjustmentReason: input.reason,
      note: input.note || null,
      createdAt: input.date,
      batchId,
    });
    await postStockAdjustment(tx, ctx.businessId, entry, input.date);
    if (input.remadeFromId) await markRemade(tx, ctx.businessId, "stock_adjustment", input.remadeFromId, entry.id);
    if (input.direction === "in") await markSoldAt(tx, ctx.businessId, input.warehouseId, [input.itemId]);
    return entry;
  });
}
