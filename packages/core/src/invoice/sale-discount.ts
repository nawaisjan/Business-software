import { toPaisa } from "@business-suite/types";
import type { DbClient } from "@business-suite/db";
import { branchSelling } from "../inventory/item-branches";
import { createSaleSchema, type CreateSaleInput } from "../validation/sale.schema";

/**
 * Whether a sale sets its own prices: a discount on the bill or on an item, a line sold below the item's price,
 * or a custom line (its price is typed, there's no list price). Needs the "sales.discount"
 * permission (plans/research/pos-ui.md). Charging more than the price is fine. The price is
 * the branch's own when it has one (B2).
 */
export async function saleSetsPrices(
  db: DbClient,
  businessId: string,
  rawInput: Pick<CreateSaleInput, "items" | "discountPercent" | "discountFlat">,
  branchId?: string | null,
): Promise<boolean> {
  const input = createSaleSchema.pick({ items: true, discountPercent: true, discountFlat: true }).parse(rawInput);
  if ([input, ...input.items].some((d) => (d.discountPercent ?? 0) > 0 || (d.discountFlat ?? 0) > 0)) return true;
  if (input.items.some((l) => !l.itemId)) return true;
  const listed = input.items.flatMap((l) => (l.itemId ? [{ ...l, itemId: l.itemId }] : []));
  const selling = await branchSelling(
    db,
    businessId,
    branchId,
    listed.map((l) => l.itemId),
  );
  // An unknown item is left to createSale, which refuses it.
  return listed.some((l) => {
    const price = selling.get(l.itemId)?.salePrice;
    return price != null && toPaisa(l.unitPrice) < price;
  });
}
