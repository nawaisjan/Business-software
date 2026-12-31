import { and, asc, eq, isNull } from "drizzle-orm";
import { itemPackings, items, units, type DbClient } from "@business-suite/db";
import { insertRow, updateRow } from "../lib/db";
import type { ItemPackInput } from "../validation/item.schema";
import { codeOwner } from "./item-codes";
import { fitsDecimals } from "./unit-decimals";
import { packTooFineMessage } from "./qty-rules";

/** A pack an item is bought or sold in: "Carton = 12" of its base unit. */
export interface ItemPack {
  id: string;
  itemId: string;
  unitId: string;
  unitName: string;
  factor: number;
  barcode: string | null;
}

/** The shop's active packs, smallest first per item (pickers join them to items). */
export async function listItemPacks(db: DbClient, businessId: string): Promise<ItemPack[]> {
  return db
    .select({
      id: itemPackings.id,
      itemId: itemPackings.itemId,
      unitId: itemPackings.unitId,
      unitName: units.name,
      factor: itemPackings.factor,
      barcode: itemPackings.barcode,
    })
    .from(itemPackings)
    .innerJoin(units, eq(units.id, itemPackings.unitId))
    .where(and(eq(itemPackings.businessId, businessId), isNull(itemPackings.archivedAt)))
    .orderBy(asc(itemPackings.itemId), asc(itemPackings.factor));
}

/**
 * Makes an item's packs match the form: edits the ones kept, adds new ones, archives the rest
 * (never deleted: synced rows). Call inside the item's transaction. Bills already made keep
 * their own copy of the pack's name and size, so changing a pack never rewrites history.
 */
export async function setItemPacks(
  tx: DbClient,
  businessId: string,
  item: { id: string; unitId: string | null },
  packs: ItemPackInput[],
): Promise<void> {
  const seenUnits = new Set<string>();
  const seenCodes = new Set<string>();
  const [base] = item.unitId
    ? await tx.select({ name: units.name, decimals: units.decimals }).from(units).where(eq(units.id, item.unitId))
    : [];
  for (const pack of packs) {
    if (!fitsDecimals(pack.factor, base?.decimals ?? 0)) throw new Error(packTooFineMessage(base ?? null));
    if (pack.unitId === item.unitId) throw new Error("A pack needs a different unit from the item's own unit.");
    if (seenUnits.has(pack.unitId)) throw new Error("Each pack needs its own unit.");
    seenUnits.add(pack.unitId);
    const [unit] = await tx
      .select({ id: units.id })
      .from(units)
      .where(and(eq(units.id, pack.unitId), eq(units.businessId, businessId)));
    if (!unit) throw new Error("This unit no longer exists.");
    if (pack.barcode) {
      if (seenCodes.has(pack.barcode)) throw new Error(`Barcode ${pack.barcode} is used twice.`);
      seenCodes.add(pack.barcode);
      await checkBarcodeFree(tx, businessId, pack.barcode, item.id);
    }
  }

  const current = await tx
    .select()
    .from(itemPackings)
    .where(and(eq(itemPackings.itemId, item.id), eq(itemPackings.businessId, businessId), isNull(itemPackings.archivedAt)));
  const kept = new Set(packs.flatMap((p) => (p.id ? [p.id] : [])));
  for (const old of current) {
    if (!kept.has(old.id)) await updateRow(tx, itemPackings, old.id, { archivedAt: Date.now() });
  }
  for (const pack of packs) {
    const fields = { unitId: pack.unitId, factor: pack.factor, barcode: pack.barcode ?? null };
    const existing = pack.id ? current.find((c) => c.id === pack.id) : undefined;
    if (pack.id && !existing) throw new Error("This pack no longer exists.");
    if (existing) {
      if (existing.unitId !== fields.unitId || existing.factor !== fields.factor || existing.barcode !== fields.barcode) {
        await updateRow(tx, itemPackings, existing.id, fields);
      }
    } else {
      await insertRow(tx, itemPackings, { businessId, itemId: item.id, ...fields });
    }
  }
}

/** A pack's barcode can't also be another item's code or another item's pack barcode. */
async function checkBarcodeFree(tx: DbClient, businessId: string, barcode: string, itemId: string) {
  const owner = await codeOwner(tx, businessId, barcode, { exceptPacksOf: itemId });
  if (owner) throw new Error(`Barcode ${barcode} already belongs to ${owner}.`);
}

/**
 * The pack a bill line was entered in, copied onto the line (name and size) so the bill reads
 * the same forever. No pack = the item's own unit (none set: no name). The quantity itself is always in base units.
 */
export async function linePack(
  tx: DbClient,
  businessId: string,
  itemId: string,
  packingId: string | undefined,
): Promise<{ unitName: string | null; unitFactor: number }> {
  if (!packingId) {
    const [unit] = await tx
      .select({ name: units.name })
      .from(items)
      .innerJoin(units, eq(units.id, items.unitId))
      .where(and(eq(items.id, itemId), eq(items.businessId, businessId)));
    return { unitName: unit?.name ?? null, unitFactor: 1 };
  }
  const [pack] = await tx
    .select({ unitName: units.name, factor: itemPackings.factor })
    .from(itemPackings)
    .innerJoin(units, eq(units.id, itemPackings.unitId))
    .where(and(eq(itemPackings.id, packingId), eq(itemPackings.itemId, itemId), eq(itemPackings.businessId, businessId)));
  if (!pack) throw new Error("This pack no longer exists. Pick the item again.");
  return { unitName: pack.unitName, unitFactor: pack.factor };
}
