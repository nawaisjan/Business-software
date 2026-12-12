import { and, asc, eq, isNull } from "drizzle-orm";
import { itemPackings, items, units, type DbClient, type Item } from "@business-suite/db";
import type { ItemPack } from "./item-packings";
import { sameCode } from "./item-codes";

/**
 * Exact match (any letter case) for a scanned or typed code: the item's own code first, then a pack's barcode
 * (scanning a carton adds a whole carton). Two items could share a code: always the oldest,
 * the same on every device. Deleted items are never found.
 */
export async function findItemByCode(
  db: DbClient,
  businessId: string,
  code: string,
): Promise<{ item: Item; pack: ItemPack | null } | null> {
  const [item] = await db
    .select()
    .from(items)
    .where(and(eq(items.businessId, businessId), sameCode(items.sku, code), isNull(items.deletedAt)))
    .orderBy(asc(items.createdAt), asc(items.id))
    .limit(1);
  if (item) return { item, pack: null };

  const [hit] = await db
    .select({
      item: items,
      pack: {
        id: itemPackings.id,
        itemId: itemPackings.itemId,
        unitId: itemPackings.unitId,
        unitName: units.name,
        factor: itemPackings.factor,
        barcode: itemPackings.barcode,
      },
    })
    .from(itemPackings)
    .innerJoin(items, eq(items.id, itemPackings.itemId))
    .innerJoin(units, eq(units.id, itemPackings.unitId))
    .where(
      and(
        eq(itemPackings.businessId, businessId),
        sameCode(itemPackings.barcode, code),
        isNull(itemPackings.archivedAt),
        isNull(items.deletedAt),
      ),
    )
    .orderBy(asc(itemPackings.createdAt), asc(itemPackings.id))
    .limit(1);
  return hit ?? null;
}
