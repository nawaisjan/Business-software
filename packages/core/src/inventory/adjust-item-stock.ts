import { recordStockChange } from "./record-stock-change";
import { adjustItemStockSchema, type AdjustItemStockInput } from "../validation/inventory.schema";
import type { DbClient } from "@business-suite/db";

export interface AdjustItemStockContext {
  businessId: string;
}

/**
 * The focused, single-item "Stock In / Stock Out" action — a thin direction-to-sign
 * wrapper around the existing recordStockChange, exactly like recordAccountTransaction
 * wraps recordAccountChange. Always posts a "manual_adjustment" stock_ledger reason,
 * same as Bulk Edit's per-row stock adjustment.
 */
export function adjustItemStock(db: DbClient, ctx: AdjustItemStockContext, rawInput: AdjustItemStockInput) {
  const input = adjustItemStockSchema.parse(rawInput);
  const signedQty = input.direction === "in" ? input.qty : -input.qty;

  return recordStockChange(db, {
    businessId: ctx.businessId,
    warehouseId: input.warehouseId,
    itemId: input.itemId,
    changeQty: signedQty,
    reason: "manual_adjustment",
    createdAt: input.date,
  });
}
