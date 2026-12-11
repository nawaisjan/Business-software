import type { DbClient } from "@business-suite/db";
import { listItemsWithStock, type ItemWithStock } from "../inventory/list-items-with-stock";
import { stockStatus } from "../inventory/stock-status";

/** stockValue (at weighted average cost) already comes with every ItemWithStock. */
export type StockSummaryRow = ItemWithStock;

export interface StockSummaryResult {
  rows: StockSummaryRow[];
  totalStockValue: number;
  totalItems: number;
  lowStockCount: number;
  criticalStockCount: number;
}

/** No date range — stock summary is always "right now," matching how the brief describes it. */
/** The whole business, or one branch's places (its stock at the business-wide average cost). */
export async function getStockSummary(db: DbClient, businessId: string, branchId?: string): Promise<StockSummaryResult> {
  // Services have no stock: they don't belong in a stock summary.
  const rows: StockSummaryRow[] = (await listItemsWithStock(db, { businessId, branchId })).filter((item) => !item.isService);
  const totalStockValue = rows.reduce((sum, r) => sum + r.stockValue, 0);
  const statuses = rows.map((r) => stockStatus(r.currentStock, r.minStockAlert));
  const lowStockCount = statuses.filter((s) => s === "low").length;
  const criticalStockCount = statuses.filter((s) => s === "out").length;

  return { rows, totalStockValue, totalItems: rows.length, lowStockCount, criticalStockCount };
}
