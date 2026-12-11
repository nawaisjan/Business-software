import { and, eq } from "drizzle-orm";
import { items, type DbClient } from "@business-suite/db";

/** Name and prices of an item right now — the "before" values for an item-change audit entry. */
export async function getItemSnapshot(db: DbClient, businessId: string, itemId: string) {
  return (
    (await db
      .select({
        name: items.name,
        salePrice: items.salePrice,
        purchasePrice: items.purchasePrice,
        wholesalePrice: items.wholesalePrice,
      })
      .from(items)
      .where(and(eq(items.id, itemId), eq(items.businessId, businessId)))
      )[0] ?? null
  );
}
