import { and, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import {
  parties,
  purchaseItems,
  purchases,
  saleItems,
  saleReturnItems,
  saleReturns,
  sales,
  type DbClient,
} from "@business-suite/db";
import { listItemsWithStock } from "./list-items-with-stock";
import { stockStatus } from "./stock-status";
import { now } from "@business-suite/types";

const DAY = 86_400_000;
/** Sales speed is the average over this many days; a suggested order covers the same span. */
export const REORDER_WINDOW_DAYS = 30;

export interface ReorderRow {
  itemId: string;
  name: string;
  sku: string | null;
  stock: number;
  reorderLevel: number | null;
  status: "out" | "low";
  /** Units sold per day over the last 30 days, net of returns. */
  avgDailySales: number;
  /** Days until it runs out at that speed; null when it isn't selling. */
  daysLeft: number | null;
  suggestedQty: number;
  supplierId: string | null;
  supplierName: string | null;
  /** Paisa per unit on the latest purchase (or the item's purchase price); null if unknown. */
  lastCost: number | null;
  /** What a purchase line needs (see the Purchase draft). */
  salePrice: number;
  unitId: string | null;
  taxTypeId: string | null;
}

/**
 * Enough for 30 days of sales, and at least back up to twice the reorder level, minus what's
 * on the shelf; whole units, at least 1 (plans/research/insights.md).
 */
export function suggestReorderQty(stock: number, reorderLevel: number | null, avgDailySales: number): number {
  const target = Math.max(Math.ceil(avgDailySales * REORDER_WINDOW_DAYS), (reorderLevel ?? 0) * 2);
  return Math.max(1, target - Math.max(0, stock));
}

/** Out-of-stock and low items with how fast they sell, what to order, and who from. */
export async function getReorderList(db: DbClient, businessId: string, asOf = now()): Promise<ReorderRow[]> {
  const items = (await listItemsWithStock(db, { businessId }))
    .map((item) => ({ item, status: stockStatus(item.currentStock, item.minStockAlert, item.isService) }))
    .filter((x): x is { item: (typeof x)["item"]; status: "out" | "low" } => x.status !== "ok");
  if (items.length === 0) return [];
  const ids = items.map((x) => x.item.id);
  const since = asOf - REORDER_WINDOW_DAYS * DAY;

  const sold = new Map(
    (
      await db
        .select({ itemId: saleItems.itemId, qty: sql<number>`ROUND(SUM(${saleItems.qty}), 3)` })
        .from(saleItems)
        .innerJoin(sales, eq(sales.id, saleItems.saleId))
        .where(
          and(eq(sales.businessId, businessId), inArray(saleItems.itemId, ids), gte(sales.date, since), isNull(sales.voidedAt)),
        )
        .groupBy(saleItems.itemId)
    ).map((r) => [r.itemId, r.qty]),
  );
  const returned = new Map(
    (
      await db
        .select({ itemId: saleReturnItems.itemId, qty: sql<number>`ROUND(SUM(${saleReturnItems.qty}), 3)` })
        .from(saleReturnItems)
        .innerJoin(saleReturns, eq(saleReturns.id, saleReturnItems.returnId))
        .where(
          and(
            eq(saleReturns.businessId, businessId),
            inArray(saleReturnItems.itemId, ids),
            gte(saleReturns.date, since),
            isNull(saleReturns.voidedAt),
          ),
        )
        .groupBy(saleReturnItems.itemId)
    ).map((r) => [r.itemId, r.qty]),
  );

  // Newest purchase line first: the first one seen per item is its last supplier and price.
  const lastBought = new Map<string, { supplierId: string | null; supplierName: string | null; unitCost: number }>();
  for (const line of await db
    .select({
      itemId: purchaseItems.itemId,
      unitCost: purchaseItems.unitCost,
      supplierId: purchases.partyId,
      supplierName: parties.name,
    })
    .from(purchaseItems)
    .innerJoin(purchases, eq(purchases.id, purchaseItems.purchaseId))
    .leftJoin(parties, eq(parties.id, purchases.partyId))
    .where(and(eq(purchases.businessId, businessId), inArray(purchaseItems.itemId, ids), isNull(purchases.voidedAt)))
    .orderBy(desc(purchases.date), desc(purchases.createdAt))) {
    if (!lastBought.has(line.itemId)) lastBought.set(line.itemId, line);
  }

  return items
    .map(({ item, status }) => {
      const avgDailySales = Math.max(0, (sold.get(item.id) ?? 0) - (returned.get(item.id) ?? 0)) / REORDER_WINDOW_DAYS;
      const last = lastBought.get(item.id);
      return {
        itemId: item.id,
        name: item.name,
        sku: item.sku,
        stock: item.currentStock,
        reorderLevel: item.minStockAlert,
        status,
        avgDailySales,
        daysLeft: avgDailySales > 0 ? Math.max(0, Math.floor(item.currentStock / avgDailySales)) : null,
        suggestedQty: suggestReorderQty(item.currentStock, item.minStockAlert, avgDailySales),
        supplierId: last?.supplierId ?? null,
        supplierName: last?.supplierName ?? null,
        lastCost: last?.unitCost ?? item.purchasePrice ?? null,
        salePrice: item.salePrice,
        unitId: item.unitId,
        taxTypeId: item.taxTypeId,
      };
    })
    .sort((a, b) =>
      a.status === b.status
        ? (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity) || a.name.localeCompare(b.name)
        : a.status === "out"
          ? -1
          : 1,
    );
}
