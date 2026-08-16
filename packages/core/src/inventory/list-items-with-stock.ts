import { eq, sql, getTableColumns } from "drizzle-orm";
import { items, stockLedger, type DbClient, type Item } from "@business-suite/db";

export interface ItemWithStock extends Omit<Item, "image"> {
  currentStock: number;
}

export interface ListItemsWithStockInput {
  businessId: string;
  search?: string;
}

/** Excludes items.image from the select — the full-size blob has no business being
 * pulled down on every list render; the detail panel fetches it on its own via getItemImage. */
const { image: _image, ...itemColumnsWithoutImage } = getTableColumns(items);

export async function listItemsWithStock(
  db: DbClient,
  input: ListItemsWithStockInput,
): Promise<ItemWithStock[]> {
  const rows = await db
    .select({
      item: itemColumnsWithoutImage,
      currentStock: sql<number>`COALESCE(SUM(${stockLedger.changeQty}), 0)`,
    })
    .from(items)
    .leftJoin(stockLedger, eq(stockLedger.itemId, items.id))
    .where(eq(items.businessId, input.businessId))
    .groupBy(items.id);

  const filtered = input.search
    ? rows.filter((r) => {
        const needle = input.search!.toLowerCase();
        return r.item.name.toLowerCase().includes(needle) || (r.item.sku?.toLowerCase().includes(needle) ?? false);
      })
    : rows;

  return filtered.map((r) => ({ ...r.item, currentStock: r.currentStock }));
}
