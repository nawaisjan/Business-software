import { and, eq, inArray, isNull } from "drizzle-orm";
import { items, type DbClient } from "@business-suite/db";
import { withTransaction } from "../lib/db";
import { itemIdsSchema } from "../validation/item.schema";

function generateSku(): string {
  // 12 random digits — plenty of entropy for a single business's catalog, and reads
  // like a normal barcode number rather than a UUID fragment.
  let code = "";
  for (let i = 0; i < 12; i++) code += Math.floor(Math.random() * 10);
  return code;
}

/**
 * Codes for printing labels (Items → Barcode labels): every item gets a code; one that already
 * has one keeps it (it may already be printed on a label). Only this business's items that
 * aren't deleted. Returns each item's code.
 */
export async function assignItemCodes(
  db: DbClient,
  ctx: { businessId: string },
  rawItemIds: string[],
): Promise<{ id: string; sku: string }[]> {
  const itemIds = itemIdsSchema.parse(rawItemIds);
  return withTransaction(db, async (tx) => {
    const rows = await tx
      .select({ id: items.id, sku: items.sku })
      .from(items)
      .where(and(eq(items.businessId, ctx.businessId), inArray(items.id, itemIds), isNull(items.deletedAt)));
    const result: { id: string; sku: string }[] = [];
    for (const row of rows) {
      let sku = row.sku;
      if (!sku) {
        sku = generateSku();
        await tx.update(items).set({ sku }).where(eq(items.id, row.id));
      }
      result.push({ id: row.id, sku });
    }
    return result;
  });
}
