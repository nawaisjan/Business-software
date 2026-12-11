import { eq } from "drizzle-orm";
import { items, type DbClient, type Item } from "@business-suite/db";
import { updateRow } from "../lib/db";

function generateSku(): string {
  // 12 random digits — plenty of entropy for a single business's catalog, and reads
  // like a normal barcode number rather than a UUID fragment.
  let code = "";
  for (let i = 0; i < 12; i++) code += Math.floor(Math.random() * 10);
  return code;
}

export interface AssignItemSkuInput {
  businessId: string;
  itemId: string;
}

/** No-op if the item already has a code — never overwrites one that's already printed on a label. */
export async function assignItemSku(db: DbClient, input: AssignItemSkuInput): Promise<Item> {
  const [item] = await db.select().from(items).where(eq(items.id, input.itemId)).limit(1);
  if (!item) {
    throw new Error("Item not found");
  }
  if (item.sku) {
    return item;
  }

  const [updated] = [await updateRow(db, items, input.itemId, { sku: generateSku() })];
  if (!updated) {
    throw new Error("Failed to assign item code");
  }
  return updated;
}
