export type StockStatus = "out" | "low" | "ok";

/**
 * One rule for "low stock" everywhere (plans/research/insights.md): out at 0 or below;
 * low at or below the item's reorder level; items without a level are only flagged when out.
 * A service has no stock, so it is never out or low.
 */
export function stockStatus(stock: number, reorderLevel: number | null | undefined, isService = false): StockStatus {
  if (isService) return "ok";
  if (stock <= 0) return "out";
  return reorderLevel != null && stock <= reorderLevel ? "low" : "ok";
}

export interface StockTotals {
  totalItems: number;
  totalStockValue: number;
  lowStockCount: number;
  criticalStockCount: number;
}

/** The figures over a list of items (Items, the stock summary report). Services have no stock: leave them out first. */
export function stockTotals(
  items: readonly { currentStock: number; minStockAlert: number | null; stockValue: number }[],
): StockTotals {
  const statuses = items.map((i) => stockStatus(i.currentStock, i.minStockAlert));
  return {
    totalItems: items.length,
    totalStockValue: items.reduce((sum, i) => sum + i.stockValue, 0),
    lowStockCount: statuses.filter((s) => s === "low").length,
    criticalStockCount: statuses.filter((s) => s === "out").length,
  };
}
