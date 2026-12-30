import { and, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { categories, items, stockTotals, type DbClient } from "@business-suite/db";
import { itemIdsSchema, setItemsCategorySchema, type SetItemsCategoryInput } from "../validation/item.schema";
import { withTransaction } from "../lib/db";
import { customItemId } from "./custom-item";
import { checkItemCodeFree } from "./item-codes";

export interface DeleteItemsResult {
  /** The items now deleted. */
  deleted: { id: string; name: string }[];
  /** Left as they were: they still have stock, which has to be counted out first. */
  withStock: { id: string; name: string; qty: number }[];
}

/** This business's own items among `ids` (never the "Other item" behind custom bill lines). */
function ownItems(businessId: string, ids: string[]) {
  return and(eq(items.businessId, businessId), inArray(items.id, ids), ne(items.id, customItemId(businessId)));
}

/**
 * Items → Delete (plans/research/items-and-stock.md). Hides the items from lists, the till, scanning
 * and pickers; old bills and history keep them, and Restore brings them back. An item that still has
 * stock is left alone: deleting it would drop its stock value from the stock reports while the books
 * still carry it, so the stock is set to 0 first (Stock in/out).
 */
export async function deleteItems(db: DbClient, ctx: { businessId: string }, rawIds: string[]): Promise<DeleteItemsResult> {
  const ids = itemIdsSchema.parse(rawIds);
  return withTransaction(db, async (tx) => {
    const rows = await tx
      .select({ id: items.id, name: items.name, qty: sql<number>`ROUND(COALESCE(SUM(${stockTotals.qty}), 0), 3)` })
      .from(items)
      .leftJoin(stockTotals, eq(stockTotals.itemId, items.id))
      .where(and(ownItems(ctx.businessId, ids), isNull(items.deletedAt)))
      .groupBy(items.id, items.name);
    const withStock = rows.filter((r) => Number(r.qty) !== 0).map((r) => ({ id: r.id, name: r.name, qty: Number(r.qty) }));
    const deleted = rows.filter((r) => Number(r.qty) === 0).map((r) => ({ id: r.id, name: r.name }));
    if (deleted.length > 0) {
      await tx
        .update(items)
        .set({ deletedAt: Date.now() })
        .where(
          and(
            eq(items.businessId, ctx.businessId),
            inArray(
              items.id,
              deleted.map((d) => d.id),
            ),
          ),
        );
    }
    return { deleted, withStock };
  });
}

/** Brings deleted items back everywhere. Returns how many were restored. */
export async function restoreItems(db: DbClient, ctx: { businessId: string }, rawIds: string[]): Promise<number> {
  const ids = itemIdsSchema.parse(rawIds);
  return withTransaction(db, async (tx) => {
    const rows = await tx
      .select({ id: items.id, sku: items.sku })
      .from(items)
      .where(and(ownItems(ctx.businessId, ids), isNotNull(items.deletedAt)));
    if (rows.length === 0) return 0;
    // Its code may have gone to another item meanwhile: a scan must still find one item.
    for (const row of rows) if (row.sku) await checkItemCodeFree(tx, ctx.businessId, row.sku, row.id);
    await tx
      .update(items)
      .set({ deletedAt: null })
      .where(
        and(
          eq(items.businessId, ctx.businessId),
          inArray(
            items.id,
            rows.map((r) => r.id),
          ),
        ),
      );
    return rows.length;
  });
}

/** Items → select → Set category: one category (or none) for all of them. Returns how many changed. */
export async function setItemsCategory(
  db: DbClient,
  ctx: { businessId: string },
  rawInput: SetItemsCategoryInput,
): Promise<number> {
  const input = setItemsCategorySchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    if (input.categoryId) {
      const [category] = await tx
        .select({ id: categories.id, archivedAt: categories.archivedAt })
        .from(categories)
        .where(and(eq(categories.id, input.categoryId), eq(categories.businessId, ctx.businessId)));
      if (!category) throw new Error("Category not found");
      if (category.archivedAt) throw new Error("That category is archived. Pick another one.");
    }
    const rows = await tx
      .select({ id: items.id })
      .from(items)
      .where(and(ownItems(ctx.businessId, input.itemIds), isNull(items.deletedAt)));
    if (rows.length === 0) return 0;
    await tx
      .update(items)
      .set({ categoryId: input.categoryId })
      .where(
        and(
          eq(items.businessId, ctx.businessId),
          inArray(
            items.id,
            rows.map((r) => r.id),
          ),
        ),
      );
    return rows.length;
  });
}
