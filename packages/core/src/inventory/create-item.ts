import { items, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { createItemSchema, type CreateItemInput } from "../validation/item.schema";
import { recordStockChange } from "./record-stock-change";

export interface CreateItemContext {
  businessId: string;
  /** Opening stock is recorded against this warehouse. */
  warehouseId: string;
}

export async function createItem(db: DbClient, ctx: CreateItemContext, rawInput: CreateItemInput) {
  const input = createItemSchema.parse(rawInput);

  const [item] = await db
    .insert(items)
    .values({
      businessId: ctx.businessId,
      name: input.name,
      sku: input.sku,
      category: input.category,
      unit: input.unit,
      categoryId: input.categoryId,
      unitId: input.unitId,
      secondaryUnitId: input.secondaryUnitId,
      unitConversionFactor: input.unitConversionFactor,
      salePrice: toPaisa(input.salePrice),
      purchasePrice: input.purchasePrice != null ? toPaisa(input.purchasePrice) : null,
      wholesalePrice: input.wholesalePrice != null ? toPaisa(input.wholesalePrice) : null,
      minWholesaleQty: input.minWholesaleQty,
      openingStock: input.openingStock,
      minStockAlert: input.minStockAlert,
      hsnCode: input.hsnCode,
    })
    .returning();

  if (!item) {
    throw new Error("Failed to create item");
  }

  if (input.openingStock !== 0) {
    await recordStockChange(db, {
      businessId: ctx.businessId,
      warehouseId: ctx.warehouseId,
      itemId: item.id,
      changeQty: input.openingStock,
      reason: "opening_stock",
      refType: "item",
      refId: item.id,
    });
  }

  return item;
}
