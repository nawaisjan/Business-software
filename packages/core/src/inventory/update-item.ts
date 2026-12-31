import { and, eq } from "drizzle-orm";
import { items, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { checkItemTaxType } from "../tax/tax-types";
import { checkItemListEntry } from "../item-lists/item-lists";
import { withTransaction } from "../lib/db";
import { setItemPacks } from "./item-packings";
import { checkNoStock, checkServiceFields } from "./service-items";
import { checkItemCodeFree } from "./item-codes";
import { updateItemSchema, type UpdateItemInput } from "../validation/item.schema";
import { compositionFields } from "./formula";
import { assertItemFitsUnit } from "./qty-rules";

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
    const [current] = await tx
      .select({ name: items.name, isService: items.isService, sku: items.sku, unitId: items.unitId })
      .from(items)
      .where(scope);
    if (!current) throw new Error("Item not found");
    const isService = input.isService ?? current.isService;
    if (isService) {
      checkServiceFields(input);
      if (!current.isService) await checkNoStock(tx, ctx.businessId, itemId, current.name);
    }
    if (input.unitId !== undefined && input.unitId !== current.unitId) {
      await assertItemFitsUnit(tx, ctx.businessId, { id: itemId, name: current.name }, input.unitId, { packs: !input.packs });
    }
    // Only a changed code is checked: two old items sharing a code can still be edited.
    const sku = input.sku === undefined ? undefined : input.sku || null;
    if (sku && sku.toLowerCase() !== (current.sku ?? "").trim().toLowerCase())
      await checkItemCodeFree(tx, ctx.businessId, sku, itemId);
    await tx
      .update(items)
      .set({
        name: input.name,
        ...(sku !== undefined && { sku }),
        categoryId: input.categoryId,
        brandId: input.brandId,
        unitId: input.unitId,
        salePrice: toPaisa(input.salePrice),
        purchasePrice: input.purchasePrice != null ? toPaisa(input.purchasePrice) : null,
        wholesalePrice: input.wholesalePrice != null ? toPaisa(input.wholesalePrice) : null,
        minWholesaleQty: input.minWholesaleQty,
        minStockAlert: isService ? null : input.minStockAlert,
        isService,
        ...((input.hasBatch !== undefined || isService) && { hasBatch: !isService && !!input.hasBatch }),
        taxTypeId: input.taxTypeId,
        ...(input.hsnCode !== undefined && { hsnCode: input.hsnCode }),
        ...(await compositionFields(tx, ctx.businessId, input.composition, itemId)),
      })
      .where(scope);
    const [item] = await tx.select().from(items).where(scope);
    if (!item) throw new Error("Item not found");
    // A service has no packs: becoming one archives them.
    if (input.packs || isService) await setItemPacks(tx, ctx.businessId, item, isService ? [] : input.packs!);
    return item;
  });
}
