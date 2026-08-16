import { eq, and } from "drizzle-orm";
import { items, type DbClient } from "@business-suite/db";

export interface GetItemImageInput {
  businessId: string;
  itemId: string;
}

export async function getItemImage(db: DbClient, input: GetItemImageInput): Promise<Buffer | null> {
  const [row] = await db
    .select({ image: items.image })
    .from(items)
    .where(and(eq(items.id, input.itemId), eq(items.businessId, input.businessId)));

  return row?.image ?? null;
}
