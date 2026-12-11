import { and, eq } from "drizzle-orm";
import { items, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { checkItemTaxType } from "../tax/tax-types";
import { checkItemListEntry } from "../item-lists/item-lists";
import { withTransaction } from "../lib/db";
import { setItemPacks } from "./item-packings";
import { checkNoStock, checkServiceFields } from "./service-items";
import { updateItemSchema, type UpdateItemInput } from "../validation/item.schema";

export interface UpdateItemContext {
  businessId: string;
}

export async function updateItem(db: DbClient, ctx: UpdateItemContext, itemId: string, rawInput: UpdateItemInput) {
  const input = updateItemSchema.parse(rawInput);

  // The item and its packs change together or not at all.
  return withTransaction(db, async (tx) => {
    await checkItemTaxType(tx, ctx, input.taxTypeId);
    await checkItemListEntry(tx, ctx.businessId, "categories", input.categoryId);
    await checkItemListEntry(tx, ctx.businessId, "brands", input.brandId);
    const scope = and(eq(items.id, itemId), eq(items.businessId, ctx.businessId));
    const [current] = await tx.select({ name: items.name, isService: items.isService }).from(items).where(scope);
    if (!current) throw new Error("Item not found");
    const isService = input.isService ?? current.isService;
    if (isService) {
      checkServiceFields(input);
      if (!current.isService) await checkNoStock(tx, ctx.businessId, itemId, current.name);
    }
    await tx
      .update(items)
      .set({
        name: input.name,
        categoryId: input.categoryId,
        brandId: input.brandId,
        unitId: input.unitId,
        salePrice: toPaisa(input.salePrice),
        purchasePrice: input.purchasePrice != null ? toPaisa(input.purchasePrice) : null,
        wholesalePrice: input.wholesalePrice != null ? toPaisa(input.wholesalePrice) : null,
        minWholesaleQty: input.minWholesaleQty,
        minStockAlert: isService ? null : input.minStockAlert,
        isService,
        taxTypeId: input.taxTypeId,
      })
      .where(scope);
    const [item] = await tx.select().from(items).where(scope);
    if (!item) throw new Error("Item not found");
    // A service has no packs: becoming one archives them.
    if (input.packs || isService) await setItemPacks(tx, ctx.businessId, item, isService ? [] : input.packs!);
    return item;
  });
}
