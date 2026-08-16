import { and, eq } from "drizzle-orm";
import { items, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { updateItemSchema, type UpdateItemInput } from "../validation/item.schema";

export interface UpdateItemContext {
  businessId: string;
}

export async function updateItem(db: DbClient, ctx: UpdateItemContext, itemId: string, rawInput: UpdateItemInput) {
  const input = updateItemSchema.parse(rawInput);

  const [item] = await db
    .update(items)
    .set({
      name: input.name,
      categoryId: input.categoryId,
      unitId: input.unitId,
      secondaryUnitId: input.secondaryUnitId,
      unitConversionFactor: input.unitConversionFactor,
      salePrice: toPaisa(input.salePrice),
      purchasePrice: input.purchasePrice != null ? toPaisa(input.purchasePrice) : null,
      wholesalePrice: input.wholesalePrice != null ? toPaisa(input.wholesalePrice) : null,
      minWholesaleQty: input.minWholesaleQty,
      minStockAlert: input.minStockAlert,
    })
    .where(and(eq(items.id, itemId), eq(items.businessId, ctx.businessId)))
    .returning();

  if (!item) {
    throw new Error("Item not found");
  }

  return item;
}
