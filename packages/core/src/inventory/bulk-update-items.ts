import { eq } from "drizzle-orm";
import { items, stockLedger, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";

export interface BulkItemUpdate {
  itemId: string;
  salePrice?: number; // rupees
  purchasePrice?: number; // rupees
  /** A delta (+/-), not an absolute value — recorded as a manual_adjustment stock_ledger entry. */
  stockAdjustment?: number;
}

export interface BulkUpdateItemsContext {
  businessId: string;
  warehouseId: string;
}

export function bulkUpdateItems(db: DbClient, ctx: BulkUpdateItemsContext, updates: BulkItemUpdate[]): number {
  let updatedCount = 0;

  db.transaction((tx) => {
    for (const update of updates) {
      if (update.salePrice != null || update.purchasePrice != null) {
        const patch: { salePrice?: number; purchasePrice?: number } = {};
        if (update.salePrice != null) patch.salePrice = toPaisa(update.salePrice);
        if (update.purchasePrice != null) patch.purchasePrice = toPaisa(update.purchasePrice);
        tx.update(items).set(patch).where(eq(items.id, update.itemId)).run();
      }

      if (update.stockAdjustment) {
        tx.insert(stockLedger)
          .values({
            businessId: ctx.businessId,
            warehouseId: ctx.warehouseId,
            itemId: update.itemId,
            changeQty: update.stockAdjustment,
            reason: "manual_adjustment",
            refType: "bulk_update",
          })
          .run();
      }

      updatedCount++;
    }
  });

  return updatedCount;
}
