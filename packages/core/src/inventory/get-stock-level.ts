import { eq, and, sql } from "drizzle-orm";
import { stockLedger, type DbClient } from "@business-suite/db";

export interface GetStockLevelInput {
  businessId: string;
  itemId: string;
  /** Omit to get the item's total stock across every warehouse. */
  warehouseId?: string;
}

/**
 * Current stock is never read from a stored column — it's always the sum of every
 * event ever recorded for this item (see stock-ledger.ts). This is what makes it safe
 * for two offline devices to both sell the same item and reconcile later without
 * one device's number silently overwriting the other's.
 */
export async function getStockLevel(db: DbClient, input: GetStockLevelInput): Promise<number> {
  const conditions = [
    eq(stockLedger.businessId, input.businessId),
    eq(stockLedger.itemId, input.itemId),
  ];
  if (input.warehouseId) {
    conditions.push(eq(stockLedger.warehouseId, input.warehouseId));
  }

  const [row] = await db
    .select({ total: sql<number>`COALESCE(SUM(${stockLedger.changeQty}), 0)` })
    .from(stockLedger)
    .where(and(...conditions));

  return row?.total ?? 0;
}
