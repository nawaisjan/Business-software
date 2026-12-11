import { eq, and } from "drizzle-orm";
import { items, type DbClient } from "@business-suite/db";

export interface SetItemImageContext {
  businessId: string;
}

export interface SetItemImageInput {
  itemId: string;
  /** Pass null to remove the image. Resizing/compression happens client-side before this call. */
  image: Buffer | null;
}

export async function setItemImage(db: DbClient, ctx: SetItemImageContext, input: SetItemImageInput) {
  const scope = and(eq(items.id, input.itemId), eq(items.businessId, ctx.businessId));
  await db.update(items).set({ image: input.image }).where(scope);
  const [item] = await db.select().from(items).where(scope);

  if (!item) {
    throw new Error("Item not found");
  }

  return item;
}
