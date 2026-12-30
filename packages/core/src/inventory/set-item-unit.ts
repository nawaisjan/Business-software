import { and, eq, isNull, ne } from "drizzle-orm";
import { itemPackings, items, units, type DbClient } from "@business-suite/db";
import { withTransaction } from "../lib/db";
import { setItemUnitSchema, type SetItemUnitInput } from "../validation/item.schema";
import { customItemId } from "./custom-item";
import { assertItemFitsUnit } from "./qty-rules";

export interface ItemUnitResult {
  itemName: string;
  unitId: string;
  unitName: string;
  /** False: nothing was written. The item has this unit, perhaps set on another till meanwhile. */
  changed: boolean;
}

/**
 * Sets an item's unit from a bill (plans/research/sale-screen.md), changing nothing else: stock and
 * prices keep their numbers, as in the item's form. If the unit was changed elsewhere since the
 * person saw it, the item keeps that one and the bill is told which.
 */
export async function setItemUnit(
  db: DbClient,
  ctx: { businessId: string },
  rawInput: SetItemUnitInput,
): Promise<ItemUnitResult> {
  const input = setItemUnitSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const scope = and(eq(items.id, input.itemId), eq(items.businessId, ctx.businessId));
    const [item] = await tx
      .select({ name: items.name, unitId: units.id, unitName: units.name })
      .from(items)
      .leftJoin(units, eq(units.id, items.unitId))
      .where(and(scope, isNull(items.deletedAt), ne(items.id, customItemId(ctx.businessId))));
    if (!item) throw new Error("Item not found");
    const asSeen = item.unitId === input.currentUnitId;
    if (item.unitId && item.unitName && (!asSeen || item.unitId === input.unitId)) {
      return { itemName: item.name, unitId: item.unitId, unitName: item.unitName, changed: false };
    }

    const [unit] = await tx
      .select({ name: units.name, archivedAt: units.archivedAt })
      .from(units)
      .where(and(eq(units.id, input.unitId), eq(units.businessId, ctx.businessId)));
    if (!unit) throw new Error("This unit no longer exists.");
    if (unit.archivedAt != null) throw new Error("That unit is archived. Pick another one.");
    const [pack] = await tx
      .select({ id: itemPackings.id })
      .from(itemPackings)
      .where(
        and(
          eq(itemPackings.itemId, input.itemId),
          eq(itemPackings.businessId, ctx.businessId),
          eq(itemPackings.unitId, input.unitId),
          isNull(itemPackings.archivedAt),
        ),
      );
    if (pack) throw new Error("A pack needs a different unit from the item's own unit.");
    await assertItemFitsUnit(tx, ctx.businessId, { id: input.itemId, name: item.name }, input.unitId);

    await tx.update(items).set({ unitId: input.unitId }).where(scope);
    return { itemName: item.name, unitId: input.unitId, unitName: unit.name, changed: true };
  });
}
