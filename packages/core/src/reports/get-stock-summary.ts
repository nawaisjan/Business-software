import type { DbClient } from "@business-suite/db";
import { listItemsWithStock, type ItemWithStock } from "../inventory/list-items-with-stock";
import { stockTotals, type StockTotals } from "../inventory/stock-status";

/** stockValue (at weighted average cost) already comes with every ItemWithStock. */
export type StockSummaryRow = ItemWithStock;

export interface StockSummaryResult extends StockTotals {
  rows: StockSummaryRow[];
}

/** No date range — stock summary is always "right now," matching how the brief describes it. */
/** The whole business, or one branch's places (its stock at the business-wide average cost). */
export async function getStockSummary(db: DbClient, businessId: string, branchId?: string): Promise<StockSummaryResult> {
  // Services have no stock: they don't belong in a stock summary.
  const rows: StockSummaryRow[] = (await listItemsWithStock(db, { businessId, branchId })).filter((item) => !item.isService);
  return { rows, ...stockTotals(rows) };
}
