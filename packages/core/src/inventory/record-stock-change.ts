import type { DbClient } from "@business-suite/db";
import { recordStockMovement, type StockMovementInput } from "../costing/stock-cost";
import { withTransaction } from "../lib/db";

export type RecordStockChangeInput = Omit<StockMovementInput, "knownValue">;

/**
 * Appends one stock movement, valued at the item's current weighted average cost (see
 * costing/stock-cost.ts). Never call this to "correct" a past row by editing it —
 * insert an offsetting entry (e.g. reason: "manual_adjustment") instead. Sufficient-stock
 * checks belong in the caller (e.g. the sale-creation flow), not here — this function's
 * only job is to record what happened.
 */
export async function recordStockChange(db: DbClient, input: RecordStockChangeInput) {
  return withTransaction(db, async (tx) => (await recordStockMovement(tx, input)).entry);
}
