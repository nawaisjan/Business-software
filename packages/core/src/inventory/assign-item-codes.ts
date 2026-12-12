import { and, eq, inArray, isNull } from "drizzle-orm";
import { items, type DbClient } from "@business-suite/db";
import { withTransaction } from "../lib/db";
import { itemIdsSchema } from "../validation/item.schema";
import { codeOwner, nextItemCode } from "./item-codes";

/**
 * Codes for printing labels (Items → Barcode labels): every item gets a code, the next short
 * number like "Make code" (see nextItemCode); one that already has one keeps it (it may already be
 * printed on a label). Only this business's items that aren't deleted. Returns each item's code.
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
    let next: string | null = null;
    for (const row of rows) {
      let sku = row.sku;
      if (!sku) {
        // The same short numbers as "Make code" (1001, 1002…), skipping any taken by a pack barcode.
        do next = next ? bump(next) : await nextItemCode(tx, ctx.businessId);
        while (await codeOwner(tx, ctx.businessId, next));
        sku = next;
        await tx.update(items).set({ sku }).where(eq(items.id, row.id));
      }
      result.push({ id: row.id, sku });
    }
    return result;
  });
}

/** B1001 → B1002: the number at the end goes up by one. */
function bump(code: string): string {
  return code.replace(/\d+$/, (n) => String(Number(n) + 1));
}
