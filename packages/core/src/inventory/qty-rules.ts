import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { itemPackings, items, stockLedger, units, type DbClient } from "@business-suite/db";
import { fitsDecimals } from "./unit-decimals";

/**
 * Quantities follow the item's unit (plans/research/selling-in-parts.md): Kg takes 1.250, Piece only
 * whole numbers. Checked here, in the backend, for every document that moves stock.
 */

interface ItemUnit {
  name: string;
  unitName: string | null;
  decimals: number;
}

async function itemUnits(db: DbClient, businessId: string, itemIds: string[]): Promise<Map<string, ItemUnit>> {
  if (!itemIds.length) return new Map();
  const rows = await db
    .select({ id: items.id, name: items.name, unitName: units.name, decimals: units.decimals })
    .from(items)
    .leftJoin(units, eq(units.id, items.unitId))
    .where(and(eq(items.businessId, businessId), inArray(items.id, [...new Set(itemIds)])));
  return new Map(rows.map((r) => [r.id, { name: r.name, unitName: r.unitName, decimals: r.decimals ?? 0 }]));
}

/** What to say when a quantity is finer than the item's unit takes. */
export function qtyTooFineMessage(item: ItemUnit): string {
  if (item.decimals > 0) return `“${item.name}” takes at most ${item.decimals} decimals (its unit is ${item.unitName}).`;
  if (!item.unitName) return `“${item.name}” has no unit, so it sells in whole numbers. Give it a unit like Kg to sell parts.`;
  return `“${item.name}” sells in whole numbers (${item.unitName}). To sell parts, turn them on for ${item.unitName} in Settings → Items.`;
}

/** Refuses a quantity finer than its item's unit takes. Lines without an item (a custom line) are free. */
export async function assertQtyFitsUnits(
  db: DbClient,
  businessId: string,
  lines: { itemId?: string | null; qty: number }[],
): Promise<void> {
  const withItem = lines.filter((l): l is { itemId: string; qty: number } => !!l.itemId);
  const found = await itemUnits(
    db,
    businessId,
    withItem.map((l) => l.itemId),
  );
  for (const line of withItem) {
    const item = found.get(line.itemId);
    if (item && !fitsDecimals(line.qty, item.decimals)) throw new Error(qtyTooFineMessage(item));
  }
}

/**
 * True when some stock movement of these items, or one of their packs (1 Thaan = 22.5 Gaz), is finer than
 * `decimals` (so the unit can't take fewer decimals, and the items can't move to a unit that does).
 * `packs: false` leaves the packs out, for a save that replaces them (setItemPacks checks the new ones).
 */
export async function hasFinerStock(
  db: DbClient,
  businessId: string,
  where: { unitId: string } | { itemId: string },
  decimals: number,
  { packs = true } = {},
): Promise<boolean> {
  const ofItems = "unitId" in where ? eq(items.unitId, where.unitId) : eq(items.id, where.itemId);
  const places = sql.raw(String(decimals));
  if (packs) {
    const [pack] = await db
      .select({ id: itemPackings.id })
      .from(itemPackings)
      .innerJoin(items, eq(items.id, itemPackings.itemId))
      .where(
        and(
          eq(itemPackings.businessId, businessId),
          isNull(itemPackings.archivedAt),
          ofItems,
          sql`ROUND(${itemPackings.factor}, ${places}) <> ${itemPackings.factor}`,
        ),
      )
      .limit(1);
    if (pack) return true;
  }
  const finer = sql`ROUND(${stockLedger.changeQty}, ${places}) <> ${stockLedger.changeQty}`;
  const [row] = await db
    .select({ id: stockLedger.id })
    .from(stockLedger)
    .innerJoin(items, eq(items.id, stockLedger.itemId))
    .where(and(eq(stockLedger.businessId, businessId), ofItems, finer))
    .limit(1);
  return !!row;
}

/**
 * An item moving to another unit (or to none): refused when its stock or packs have parts the new unit can't
 * take. `packs: false` when the same save replaces the packs.
 */
export async function assertItemFitsUnit(
  db: DbClient,
  businessId: string,
  item: { id: string; name: string },
  unitId: string | null,
  options?: { packs?: boolean },
): Promise<void> {
  const [unit] = unitId ? await db.select({ decimals: units.decimals }).from(units).where(eq(units.id, unitId)) : [];
  if (await hasFinerStock(db, businessId, { itemId: item.id }, unit?.decimals ?? 0, options)) {
    throw new Error(`“${item.name}” has parts in its stock or packs (like 1.5), so its unit must take parts too.`);
  }
}

/** What to say when a pack is finer than its item's unit takes (a pack of 22.5 Piece). */
export function packTooFineMessage(unit: { name: string; decimals: number } | null): string {
  return unit && unit.decimals > 0
    ? `A pack can hold at most ${unit.decimals} decimals of ${unit.name}.`
    : `A pack must hold a whole number of ${unit?.name ?? "units"}. To use parts, turn them on for the item's unit in Settings → Items.`;
}
