import { and, eq, gt, inArray, isNotNull, isNull, ne, or, sql, getTableColumns, asc, desc } from "drizzle-orm";
import { branches, itemBranches, items, stockTotals, warehouses, type DbClient, type Item } from "@business-suite/db";
import { branchesDiffer } from "./item-branches";
import { searchItemIds } from "../search/full-text";
import { byRank } from "../search/rank";
import { customItemId } from "./custom-item";
import { unsellableStock } from "./batches";

export interface ItemWithStock extends Omit<Item, "image"> {
  /** Whether the item has a picture (fetched on its own with getItemImage). */
  hasImage: boolean;
  currentStock: number;
  /** Of currentStock, what can't be sold: in expired batches or batches stopped from selling. */
  cantSell: number;
  /** Weighted average cost per unit (paisa, rounded), or null when there's no valid average
   * (no stock, or stock never valued). A cost — stripped by withoutCosts for cashiers. */
  averageCost: number | null;
  /** Value of the stock on hand (paisa) at average cost; falls back to qty × purchase price
   * when the item has no valid average. 0 when stock is 0 or below. Stripped like averageCost. */
  stockValue: number;
  /** With more than one branch: some branch doesn't sell it or sells it at its own price. */
  variesByBranch: boolean;
  /** For one branch's view: the other branches that have it, most first ("0 here · 12 in Karachi"). */
  stockElsewhere: { branchName: string; qty: number }[];
}

/** Stock value shown for an item from its stock totals — see costing/stock-cost.ts. */
export function itemStockValue(
  qty: number,
  value: number,
  purchasePrice: number | null,
): { averageCost: number | null; stockValue: number } {
  if (qty <= 0) return { averageCost: null, stockValue: 0 };
  if (value > 0) return { averageCost: Math.round(value / qty), stockValue: value };
  return { averageCost: null, stockValue: qty * (purchasePrice ?? 0) };
}

export interface ListItemsWithStockInput {
  businessId: string;
  search?: string;
  /**
   * A branch's selling view (POS, Sale): only the items it sells, at its price, with the stock in
   * its own shop and godowns. Without it: every item, its own price, the business's stock.
   */
  branchId?: string | null;
  /** Only the deleted items (Items → Deleted), to restore them. Without it they're left out everywhere. */
  deleted?: boolean;
}

/** Excludes items.image from the select — the full-size blob has no business being
 * pulled down on every list render; the detail panel fetches it on its own via getItemImage. */
const { image: _image, ...itemColumnsWithoutImage } = getTableColumns(items);

/** How a screen asks for the list: priced and counted for this till's branch, or for a branch picked to look at. */
export interface ItemsListOptions {
  sellHere?: boolean;
  branchView?: boolean;
  branchId?: string;
  deleted?: boolean;
}

export async function listItemsWithStock(db: DbClient, input: ListItemsWithStockInput): Promise<ItemWithStock[]> {
  // Search narrows to the index's matches first (best first), so a big catalogue stays fast.
  const matchIds = input.search?.trim() ? await searchItemIds(db, input.businessId, input.search, 200) : null;
  if (matchIds?.length === 0) return [];
  const branchId = input.branchId ?? null;
  const multiBranch = await branchesDiffer(db, input.businessId);
  const differ = branchId != null && multiBranch;
  // Stock is counted at the branch's own places; its value is at the item's one average cost.
  const here = branchId
    ? sql`${stockTotals.warehouseId} IN (SELECT ${warehouses.id} FROM ${warehouses} WHERE ${warehouses.branchId} = ${branchId})`
    : sql`1 = 1`;
  const varies = multiBranch
    ? sql<number>`MAX(CASE WHEN ${items.allBranches} = 0 OR EXISTS (SELECT 1 FROM ${itemBranches} ib WHERE ib.item_id = ${items.id} AND (ib.sold = 0 OR ib.sale_price IS NOT NULL)) THEN 1 ELSE 0 END)`
    : sql<number>`0`;
  const rows = await db
    .select({
      item: itemColumnsWithoutImage,
      hasImage: sql<number>`MAX(CASE WHEN ${items.image} IS NULL THEN 0 ELSE 1 END)`,
      currentStock: sql<number>`ROUND(COALESCE(SUM(CASE WHEN ${here} THEN ${stockTotals.qty} ELSE 0 END), 0), 3)`,
      totalStock: sql<number>`ROUND(COALESCE(SUM(${stockTotals.qty}), 0), 3)`,
      stockValueRaw: sql<number>`COALESCE(SUM(${stockTotals.value}), 0)`,
      branchPrice: sql<number | null>`MAX(${itemBranches.salePrice})`,
      varies,
    })
    .from(items)
    .leftJoin(stockTotals, eq(stockTotals.itemId, items.id))
    .leftJoin(itemBranches, and(eq(itemBranches.itemId, items.id), eq(itemBranches.branchId, differ ? branchId : "")))
    .where(
      and(
        eq(items.businessId, input.businessId),
        // The "Other item" behind custom bill lines isn't something to pick, stock or edit.
        ne(items.id, customItemId(input.businessId)),
        input.deleted ? isNotNull(items.deletedAt) : isNull(items.deletedAt),
        matchIds ? inArray(items.id, matchIds) : undefined,
        differ ? or(eq(itemBranches.sold, true), and(isNull(itemBranches.sold), eq(items.allBranches, true))) : undefined,
      ),
    )
    .groupBy(items.id)
    .orderBy(asc(items.name));

  const elsewhere = new Map<string, { branchName: string; qty: number }[]>();
  if (differ) {
    const qty = sql<number>`ROUND(SUM(${stockTotals.qty}), 3)`;
    const held = await db
      .select({ itemId: stockTotals.itemId, branchName: branches.name, qty })
      .from(stockTotals)
      .innerJoin(warehouses, eq(warehouses.id, stockTotals.warehouseId))
      .innerJoin(branches, eq(branches.id, warehouses.branchId))
      .where(
        and(
          eq(stockTotals.businessId, input.businessId),
          ne(warehouses.branchId, branchId),
          matchIds ? inArray(stockTotals.itemId, matchIds) : undefined,
        ),
      )
      .groupBy(stockTotals.itemId, branches.id, branches.name)
      .having(gt(qty, 0))
      .orderBy(desc(qty));
    for (const h of held)
      elsewhere.set(h.itemId, [...(elsewhere.get(h.itemId) ?? []), { branchName: h.branchName, qty: Number(h.qty) }]);
  }

  const cantSell = await unsellableStock(db, { businessId: input.businessId, branchId });
  const ordered = matchIds ? byRank(rows, matchIds, (r) => r.item.id) : rows;
  return ordered.map((r) => {
    const currentStock = Number(r.currentStock);
    const whole = itemStockValue(Number(r.totalStock), Number(r.stockValueRaw), r.item.purchasePrice);
    const unit = whole.averageCost ?? r.item.purchasePrice ?? 0;
    return {
      ...r.item,
      salePrice: r.branchPrice != null ? Number(r.branchPrice) : r.item.salePrice,
      hasImage: Number(r.hasImage) === 1,
      currentStock,
      cantSell: cantSell.get(r.item.id) ?? 0,
      ...(branchId
        ? { averageCost: whole.averageCost, stockValue: currentStock > 0 ? Math.round(currentStock * unit) : 0 }
        : whole),
      variesByBranch: Number(r.varies) === 1,
      stockElsewhere: elsewhere.get(r.item.id) ?? [],
    };
  });
}
