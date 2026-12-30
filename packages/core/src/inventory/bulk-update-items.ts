import { and, eq } from "drizzle-orm";
import { items, type DbClient } from "@business-suite/db";
import { recordStockMovement } from "../costing/stock-cost";
import { toPaisa } from "@business-suite/types";
import { postStockAdjustment } from "../books/stock-adjustment";
import { withTransaction } from "../lib/db";
import { assertQtyFitsUnits } from "./qty-rules";
import { hsCodeSchema } from "../validation/item.schema";

export interface BulkItemUpdate {
  itemId: string;
  salePrice?: number; // rupees
  purchasePrice?: number; // rupees
  /** A delta (+/-), not an absolute value — recorded as a manual_adjustment (a count correction). */
  stockAdjustment?: number;
  /** FBR's HS code (3401.1100); "" removes it. */
  hsnCode?: string;
}

export interface BulkUpdateItemsContext {
  businessId: string;
  warehouseId: string;
}

export async function bulkUpdateItems(db: DbClient, ctx: BulkUpdateItemsContext, updates: BulkItemUpdate[]): Promise<number> {
  let updatedCount = 0;

  await withTransaction(db, async (tx) => {
    await assertQtyFitsUnits(
      tx,
      ctx.businessId,
      updates.filter((u) => u.stockAdjustment).map((u) => ({ itemId: u.itemId, qty: Math.abs(u.stockAdjustment!) })),
    );
    for (const update of updates) {
      if (update.salePrice != null || update.purchasePrice != null || update.hsnCode !== undefined) {
        const patch: { salePrice?: number; purchasePrice?: number; hsnCode?: string | null } = {};
        if (update.salePrice != null) patch.salePrice = toPaisa(update.salePrice);
        if (update.purchasePrice != null) patch.purchasePrice = toPaisa(update.purchasePrice);
        if (update.hsnCode !== undefined) patch.hsnCode = hsCodeSchema.parse(update.hsnCode);
        await tx
          .update(items)
          .set(patch)
          .where(and(eq(items.id, update.itemId), eq(items.businessId, ctx.businessId)));
      }

      if (update.stockAdjustment) {
        // At the current average cost (after any purchase-price change above, which only
        // matters when the item has no average yet).
        const { entry } = await recordStockMovement(tx, {
          businessId: ctx.businessId,
          warehouseId: ctx.warehouseId,
          itemId: update.itemId,
          changeQty: update.stockAdjustment,
          reason: "manual_adjustment",
          refType: "bulk_update",
          adjustmentReason: "count",
        });
        await postStockAdjustment(tx, ctx.businessId, entry, entry.createdAt);
      }

      updatedCount++;
    }
  });

  return updatedCount;
}
