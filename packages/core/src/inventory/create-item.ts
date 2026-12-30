import { items, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { createItemSchema, type CreateItemInput } from "../validation/item.schema";
import { batchFor, itemsNeedingBatch } from "./batches";
import { recordStockMovement } from "../costing/stock-cost";
import { withTransaction, insertRow } from "../lib/db";
import { postOpeningBalance } from "../books/post-journal";
import { checkItemTaxType } from "../tax/tax-types";
import { checkItemListEntry } from "../item-lists/item-lists";
import { setItemPacks } from "./item-packings";
import { checkServiceFields } from "./service-items";
import { checkItemCodeFree } from "./item-codes";
import { compositionFields } from "./formula";
import { assertQtyFitsUnits } from "./qty-rules";

export interface CreateItemContext {
  businessId: string;
  /** Opening stock is recorded against this warehouse. */
  warehouseId: string;
}

export async function createItem(db: DbClient, ctx: CreateItemContext, rawInput: CreateItemInput) {
  const input = createItemSchema.parse(rawInput);

  // Item + its opening stock in one transaction: no item without its stock row, or vice versa.
  return withTransaction(db, async (tx) => {
    await checkItemTaxType(tx, ctx, input.taxTypeId);
    await checkItemListEntry(tx, ctx.businessId, "categories", input.categoryId);
    await checkItemListEntry(tx, ctx.businessId, "brands", input.brandId);
    const isService = input.isService ?? false;
    if (isService) checkServiceFields(input);
    if (input.sku) await checkItemCodeFree(tx, ctx.businessId, input.sku);
    const item = await insertRow(tx, items, {
      businessId: ctx.businessId,
      name: input.name,
      sku: input.sku || null,
      category: input.category,
      unit: input.unit,
      categoryId: input.categoryId,
      brandId: input.brandId ?? null,
      unitId: input.unitId,
      salePrice: toPaisa(input.salePrice),
      purchasePrice: input.purchasePrice != null ? toPaisa(input.purchasePrice) : null,
      wholesalePrice: input.wholesalePrice != null ? toPaisa(input.wholesalePrice) : null,
      minWholesaleQty: input.minWholesaleQty,
      openingStock: input.openingStock,
      minStockAlert: isService ? null : input.minStockAlert,
      isService,
      hasBatch: !isService && (input.hasBatch ?? false),
      ...(await compositionFields(tx, ctx.businessId, input.composition)),
      hsnCode: input.hsnCode,
      taxTypeId: input.taxTypeId ?? null,
    });

    if (!item) {
      throw new Error("Failed to create item");
    }
    if (input.packs?.length) await setItemPacks(tx, ctx.businessId, item, input.packs);
    await assertQtyFitsUnits(tx, ctx.businessId, [{ itemId: item.id, qty: input.openingStock }]);

    if (input.openingStock !== 0) {
      // Valued at the purchase price entered on the form (cost unknown if none).
      const needed = await itemsNeedingBatch(tx, ctx.businessId, [item.id]);
      await recordStockMovement(tx, {
        businessId: ctx.businessId,
        warehouseId: ctx.warehouseId,
        itemId: item.id,
        changeQty: input.openingStock,
        reason: "opening_stock",
        refType: "item",
        refId: item.id,
        batchId: await batchFor(tx, ctx.businessId, item.id, needed, input.openingBatch),
      });
      await postOpeningBalance(tx, { businessId: ctx.businessId, refType: "item", refId: item.id });
    }

    return item;
  });
}
