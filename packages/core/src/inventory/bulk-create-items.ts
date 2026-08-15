import { items, stockLedger, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { bulkImportItemRowSchema } from "../validation/bulk-import.schema";

export interface BulkCreateItemsContext {
  businessId: string;
  warehouseId: string;
}

export interface BulkCreateItemsResult {
  createdCount: number;
  errors: { row: number; message: string }[];
}

/**
 * One row failing validation doesn't abort the rest — a shopkeeper importing 200
 * items shouldn't lose all 200 because row 47 had a typo in the price column. Valid
 * rows still commit in one transaction each (via the same sync-transaction pattern
 * as createSale/createPurchase).
 */
export function bulkCreateItems(db: DbClient, ctx: BulkCreateItemsContext, rows: unknown[]): BulkCreateItemsResult {
  const errors: { row: number; message: string }[] = [];
  let createdCount = 0;

  db.transaction((tx) => {
    rows.forEach((raw, index) => {
      const parsed = bulkImportItemRowSchema.safeParse(raw);
      if (!parsed.success) {
        errors.push({ row: index + 1, message: parsed.error.issues[0]?.message ?? "Invalid row" });
        return;
      }
      const input = parsed.data;

      const item = tx
        .insert(items)
        .values({
          businessId: ctx.businessId,
          name: input.name,
          sku: input.sku,
          category: input.category,
          unit: input.unit,
          salePrice: toPaisa(input.salePrice),
          purchasePrice: input.purchasePrice != null ? toPaisa(input.purchasePrice) : null,
          openingStock: input.openingStock,
          minStockAlert: input.minStockAlert,
        })
        .returning()
        .get();

      if (input.openingStock !== 0) {
        tx.insert(stockLedger)
          .values({
            businessId: ctx.businessId,
            warehouseId: ctx.warehouseId,
            itemId: item.id,
            changeQty: input.openingStock,
            reason: "opening_stock",
            refType: "item",
            refId: item.id,
          })
          .run();
      }

      createdCount++;
    });
  });

  return { createdCount, errors };
}
