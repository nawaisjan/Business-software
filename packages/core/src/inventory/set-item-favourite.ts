import { and, eq } from "drizzle-orm";
import { items, type DbClient } from "@business-suite/db";

/** Pins an item to (or unpins it from) the till's Favourites tab, for the whole shop. */
export async function setItemFavourite(db: DbClient, ctx: { businessId: string }, input: { itemId: string; favourite: boolean }) {
  const scope = and(eq(items.id, input.itemId), eq(items.businessId, ctx.businessId));
  const [item] = await db.select({ id: items.id, posFavourite: items.posFavourite }).from(items).where(scope);
  if (!item) throw new Error("Item not found");
  // Re-saving the same value would only create a sync change; skip it.
  if (item.posFavourite !== input.favourite) await db.update(items).set({ posFavourite: input.favourite }).where(scope);
  return { id: item.id, posFavourite: input.favourite };
}
