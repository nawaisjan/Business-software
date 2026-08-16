import type { DbClient } from "@business-suite/db";
import { listItemsWithStock, type ItemWithStock } from "../inventory/list-items-with-stock";

export interface StockSummaryRow extends ItemWithStock {
  stockValue: number;
}

export interface StockSummaryResult {
  rows: StockSummaryRow[];
  totalStockValue: number;
  totalItems: number;
  lowStockCount: number;
  criticalStockCount: number;
}

const DEFAULT_LOW_STOCK_THRESHOLD = 5;

/** No date range — stock summary is always "right now," matching how the brief describes it. */
export async function getStockSummary(db: DbClient, businessId: string): Promise<StockSummaryResult> {
  const items = await listItemsWithStock(db, { businessId });
  const rows = items.map((item) => ({ ...item, stockValue: item.currentStock * (item.purchasePrice ?? 0) }));
  const totalStockValue = rows.reduce((sum, r) => sum + r.stockValue, 0);

  let lowStockCount = 0;
  let criticalStockCount = 0;
  for (const row of rows) {
    if (row.currentStock <= 0) {
      criticalStockCount += 1;
    } else if (row.currentStock <= (row.minStockAlert ?? DEFAULT_LOW_STOCK_THRESHOLD)) {
      lowStockCount += 1;
    }
  }

  return { rows, totalStockValue, totalItems: rows.length, lowStockCount, criticalStockCount };
}
