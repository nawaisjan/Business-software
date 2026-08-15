import { and, eq } from "drizzle-orm";
import { items, type DbClient, type Item } from "@business-suite/db";

export interface GetItemBySkuInput {
  businessId: string;
  sku: string;
}

/**
 * Exact match only — this is what a barcode scanner's "type the code, then Enter"
 * behavior needs, as opposed to listItemsWithStock's fuzzy name/sku search.
 */
export async function getItemBySku(db: DbClient, input: GetItemBySkuInput): Promise<Item | null> {
  const [item] = await db
    .select()
    .from(items)
    .where(and(eq(items.businessId, input.businessId), eq(items.sku, input.sku)))
    .limit(1);
  return item ?? null;
}
