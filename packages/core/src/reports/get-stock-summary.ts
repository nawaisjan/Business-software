import type { DbClient } from "@business-suite/db";
import { listItemsWithStock, type ItemWithStock } from "../inventory/list-items-with-stock";

export interface StockSummaryRow extends ItemWithStock {
  stockValue: number;
}

export interface StockSummaryResult {
  rows: StockSummaryRow[];
  totalStockValue: number;
}

/** No date range — stock summary is always "right now," matching how the brief describes it. */
export async function getStockSummary(db: DbClient, businessId: string): Promise<StockSummaryResult> {
  const items = await listItemsWithStock(db, { businessId });
  const rows = items.map((item) => ({ ...item, stockValue: item.currentStock * (item.purchasePrice ?? 0) }));
  const totalStockValue = rows.reduce((sum, r) => sum + r.stockValue, 0);
  return { rows, totalStockValue };
}
