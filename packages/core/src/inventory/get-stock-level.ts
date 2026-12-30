import { eq, and, sql } from "drizzle-orm";
import { stockTotals, type DbClient } from "@business-suite/db";

export interface GetStockLevelInput {
  businessId: string;
  itemId: string;
  /** Omit to get the item's total stock across every warehouse. */
  warehouseId?: string;
}

/**
 * An item's current stock: the sum of every movement ever recorded for it, kept ready in
 * stock_totals. Movements only ever add up, so two offline devices can both sell the same item
 * and agree later without one number overwriting the other.
 */
export async function getStockLevel(db: DbClient, input: GetStockLevelInput): Promise<number> {
  const conditions = [eq(stockTotals.businessId, input.businessId), eq(stockTotals.itemId, input.itemId)];
  if (input.warehouseId) {
    conditions.push(eq(stockTotals.warehouseId, input.warehouseId));
  }

  const [row] = await db
    .select({ total: sql<number>`ROUND(COALESCE(SUM(${stockTotals.qty}), 0), 3)` })
    .from(stockTotals)
    .where(and(...conditions));

  return row?.total ?? 0;
}
