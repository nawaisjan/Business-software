import { and, eq, inArray, isNull } from "drizzle-orm";
import { itemBranches, items, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { withTransaction } from "../lib/db";
import { changeRatesSchema, type ChangeRatesInput } from "../validation/inventory.schema";
import { branchesDiffer } from "./item-branches";
import { customItemId } from "./custom-item";

export interface RateChange {
  itemId: string;
  name: string;
  /** Paisa. */
  oldPrice: number;
  newPrice: number;
  /** The branch's own price changed, not the item's. */
  branchPrice: boolean;
}

export interface ChangeRatesResult {
  changed: RateChange[];
  /** Rows whose price changed since the screen loaded them (someone else changed it): left as they are. */
  skipped: { itemId: string; name: string }[];
}

/**
 * Today's rates (plans/research/kiryana.md K1): saves many sale prices at once, for the price this
 * till's branch sells at. When branches have their own prices and this branch has one for the item,
 * that branch price changes; otherwise the item's own price (as on the item's form). Packs have no
 * price of their own, so they follow (factor × price). A row whose current price is no longer the
 * `expected` one is skipped, so an undo never overwrites a newer change.
 */
export async function changeRates(
  db: DbClient,
  ctx: { businessId: string; branchId?: string | null },
  rawInput: ChangeRatesInput,
): Promise<ChangeRatesResult> {
  const input = changeRatesSchema.parse(rawInput);
  const ids = [...new Set(input.changes.map((c) => c.itemId))];
  if (ids.length !== input.changes.length) throw new Error("An item is listed twice.");

  return withTransaction(db, async (tx) => {
    const found = await tx
      .select({ id: items.id, name: items.name, salePrice: items.salePrice })
      .from(items)
      .where(and(eq(items.businessId, ctx.businessId), inArray(items.id, ids), isNull(items.deletedAt)));
    const byId = new Map(found.map((i) => [i.id, i]));
    const branchRows =
      ctx.branchId && (await branchesDiffer(tx, ctx.businessId))
        ? await tx
            .select({ id: itemBranches.id, itemId: itemBranches.itemId, salePrice: itemBranches.salePrice })
            .from(itemBranches)
            .where(and(eq(itemBranches.branchId, ctx.branchId), inArray(itemBranches.itemId, ids)))
        : [];
    const ownPrice = new Map(branchRows.flatMap((r) => (r.salePrice != null ? [[r.itemId, r] as const] : [])));

    const result: ChangeRatesResult = { changed: [], skipped: [] };
    for (const change of input.changes) {
      const item = byId.get(change.itemId);
      if (!item || item.id === customItemId(ctx.businessId)) throw new Error("An item in the list no longer exists.");
      const branch = ownPrice.get(item.id);
      const oldPrice = branch ? branch.salePrice! : item.salePrice;
      const newPrice = toPaisa(change.salePrice);
      if (change.expected != null && toPaisa(change.expected) !== oldPrice) {
        result.skipped.push({ itemId: item.id, name: item.name });
        continue;
      }
      if (newPrice === oldPrice) continue;
      if (branch) await tx.update(itemBranches).set({ salePrice: newPrice }).where(eq(itemBranches.id, branch.id));
      else await tx.update(items).set({ salePrice: newPrice }).where(eq(items.id, item.id));
      result.changed.push({ itemId: item.id, name: item.name, oldPrice, newPrice, branchPrice: !!branch });
    }
    return result;
  });
}
