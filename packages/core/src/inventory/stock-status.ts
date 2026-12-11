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
