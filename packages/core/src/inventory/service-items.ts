import { and, eq, inArray, sql } from "drizzle-orm";
import { businesses, items, stockTotals } from "@business-suite/db";
import type { Db } from "../lib/db";
import { getCostPosition } from "../costing/stock-cost";

/**
 * Service items (plans/research/items-and-stock.md): sold on bills like any item, but never have
 * stock — no opening stock, packs, low-stock alert or stock movement of any kind.
 */
export function checkServiceFields(input: { openingStock?: number; packs?: unknown[] }) {
  if (input.openingStock) throw new Error("A service has no stock, so it can't have opening stock.");
  if (input.packs?.length) throw new Error("A service has no packs.");
}

/** Turning a product into a service: only once it has no stock left anywhere. */
export async function checkNoStock(tx: Db, businessId: string, itemId: string, name: string) {
  const { qty } = await getCostPosition(tx, businessId, itemId);
  if (qty !== 0) throw new Error(`${name} still has ${qty} in stock. Bring its stock to zero first, then make it a service.`);
}

/** The service items among these ids (one query for a whole bill). */
export async function serviceItemIds(tx: Db, businessId: string, itemIds: string[]): Promise<Set<string>> {
  if (itemIds.length === 0) return new Set();
  const rows = await tx
    .select({ id: items.id })
    .from(items)
    .where(and(eq(items.businessId, businessId), inArray(items.id, [...new Set(itemIds)]), eq(items.isService, true)));
  return new Set(rows.map((r) => r.id));
}

/** Stock on hand of these items in one place (items with no movements are missing: 0). */
export async function stockAt(tx: Db, businessId: string, warehouseId: string, itemIds: string[]): Promise<Map<string, number>> {
  if (itemIds.length === 0) return new Map();
  const rows = await tx
    .select({ itemId: stockTotals.itemId, qty: sql<number>`ROUND(COALESCE(SUM(${stockTotals.qty}), 0), 3)` })
    .from(stockTotals)
    .where(
      and(eq(stockTotals.businessId, businessId), eq(stockTotals.warehouseId, warehouseId), inArray(stockTotals.itemId, itemIds)),
    )
    .groupBy(stockTotals.itemId);
  return new Map(rows.map((r) => [r.itemId, Number(r.qty)]));
}

/**
 * "Stop sale when stock would go below zero" (Settings → Items, off by default): refuses a bill (or
 * a transfer) that would take any item below zero in its place, counting every line of the same
 * item. Services have no stock and are never checked. Called before anything is written.
 */
export async function checkStockFor(
  tx: Db,
  businessId: string,
  place: { id: string; name?: string },
  lines: { itemId: string; qty: number }[],
  doc: "bill" | "transfer",
  services: Set<string> = new Set(),
) {
  const [shop] = await tx.select({ on: businesses.stopSaleBelowZero }).from(businesses).where(eq(businesses.id, businessId));
  if (!shop?.on) return;
  const wanted = new Map<string, number>();
  for (const line of lines) if (!services.has(line.itemId)) wanted.set(line.itemId, (wanted.get(line.itemId) ?? 0) + line.qty);
  for (const [itemId, qty] of wanted) if (qty <= 0) wanted.delete(itemId);
  if (wanted.size === 0) return;
  const stock = await stockAt(tx, businessId, place.id, [...wanted.keys()]);
  for (const [itemId, qty] of wanted) {
    const have = stock.get(itemId) ?? 0;
    if (qty > have) {
      const [item] = await tx.select({ name: items.name }).from(items).where(eq(items.id, itemId));
      if (doc === "transfer") {
        throw new Error(
          have > 0
            ? `${item?.name}: only ${have} in stock at ${place.name}, this transfer moves ${qty}. Change the quantity or add stock first.`
            : `${item?.name} is out of stock at ${place.name}. Add stock first, or remove it from the transfer.`,
        );
      }
      throw new Error(
        have > 0
          ? `${item?.name}: only ${have} in stock, this bill sells ${qty}. Change the quantity or add stock first.`
          : `${item?.name} is out of stock. Add stock first, or remove it from the bill.`,
      );
    }
  }
}
