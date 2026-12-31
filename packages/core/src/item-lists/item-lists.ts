import { and, asc, eq } from "drizzle-orm";
import { brands, categories, units, type Brand, type Category, type DbClient, type Unit } from "@business-suite/db";
import { insertRow, updateRow, withTransaction } from "../lib/db";
import { hasFinerStock } from "../inventory/qty-rules";
import { suggestUnitDecimals } from "../inventory/unit-decimals";
import {
  archiveItemListEntrySchema,
  saveItemListEntrySchema,
  type ArchiveItemListEntryInput,
  type ItemListKind,
  type SaveItemListEntryInput,
} from "../validation/item-list.schema";

const TABLES = { categories, brands, units } as const;
const NOUN: Record<ItemListKind, string> = { categories: "category", brands: "brand", units: "unit" };

export type ItemListRow<K extends ItemListKind> = K extends "categories" ? Category : K extends "brands" ? Brand : Unit;
/** Any entry; parentId is only ever set on categories. */
type AnyEntry = Brand & { parentId?: string | null; fbrUom?: string | null; decimals?: number };

const sameName = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/** Every entry of one list, archived ones too (old items still show their names), A→Z. */
export async function listItemList<K extends ItemListKind>(db: DbClient, businessId: string, kind: K): Promise<ItemListRow<K>[]> {
  const table = TABLES[kind] as typeof brands;
  const rows = await db.select().from(table).where(eq(table.businessId, businessId)).orderBy(asc(table.name));
  return rows as ItemListRow<K>[];
}

/**
 * Adds or renames an entry. Items point at it by id, so a rename shows everywhere at once.
 * Names are unique per list (ignoring case and spaces), archived entries included.
 */
export async function saveItemListEntry(db: DbClient, businessId: string, raw: SaveItemListEntryInput): Promise<AnyEntry> {
  const input = saveItemListEntrySchema.parse(raw);
  const noun = NOUN[input.kind];
  return withTransaction(db, async (tx) => {
    const rows = (await listItemList(tx, businessId, input.kind)) as AnyEntry[];
    const current = input.id ? rows.find((r) => r.id === input.id) : undefined;
    if (input.id && !current) throw new Error(`This ${noun} no longer exists.`);
    const clash = rows.find((r) => r.id !== input.id && sameName(r.name, input.name));
    if (clash) {
      throw new Error(
        clash.archivedAt != null
          ? `An archived ${noun} is called “${clash.name}”. Restore it instead.`
          : `A ${noun} called “${clash.name}” already exists.`,
      );
    }

    const fields: { name: string; parentId?: string | null; fbrUom?: string | null; decimals?: number } = { name: input.name };
    if (input.kind === "units" && input.fbrUom !== undefined) fields.fbrUom = input.fbrUom;
    if (input.kind === "units") {
      const unit = current as Unit | undefined;
      const decimals = input.decimals ?? (unit ? undefined : suggestUnitDecimals(input.name));
      if (
        unit &&
        decimals !== undefined &&
        decimals < unit.decimals &&
        (await hasFinerStock(tx, businessId, { unitId: unit.id }, decimals))
      ) {
        throw new Error(
          `Items in “${unit.name}” already have parts in their stock or packs (like 1.5), so it can't take fewer decimals.`,
        );
      }
      if (decimals !== undefined) fields.decimals = decimals;
    }
    if (input.kind === "categories" && input.parentId !== undefined) {
      const parent = input.parentId ? rows.find((r) => r.id === input.parentId) : null;
      if (input.parentId) {
        if (!parent || parent.archivedAt != null) throw new Error("The parent category no longer exists.");
        if (parent.id === input.id) throw new Error("A category can't be inside itself.");
        if (parent.parentId) throw new Error(`“${parent.name}” is already inside another category; pick a top-level one.`);
        if (current && rows.some((r) => r.parentId === current.id && r.archivedAt == null)) {
          throw new Error(`“${current.name}” has categories inside it, so it can't go inside another one.`);
        }
      }
      fields.parentId = parent?.id ?? null;
    }

    const table = TABLES[input.kind] as typeof categories;
    return current
      ? ((await updateRow(tx, table, current.id, fields)) as AnyEntry)
      : ((await insertRow(tx, table, { businessId, ...fields })) as AnyEntry);
  });
}

/** Hides an entry from pickers (never deleted: synced, and old items still show it) or brings it back. */
export async function archiveItemListEntry(db: DbClient, businessId: string, raw: ArchiveItemListEntryInput): Promise<AnyEntry> {
  const input = archiveItemListEntrySchema.parse(raw);
  return withTransaction(db, async (tx) => {
    const rows = (await listItemList(tx, businessId, input.kind)) as AnyEntry[];
    const entry = rows.find((r) => r.id === input.id);
    if (!entry) throw new Error(`This ${NOUN[input.kind]} no longer exists.`);
    if (input.archived && rows.some((r) => r.parentId === entry.id && r.archivedAt == null)) {
      throw new Error(`Archive or move the categories inside “${entry.name}” first.`);
    }
    const parent = entry.parentId ? rows.find((r) => r.id === entry.parentId) : undefined;
    if (!input.archived && parent?.archivedAt != null) throw new Error(`Restore “${parent.name}” first.`);
    const table = TABLES[input.kind] as typeof categories;
    return (await updateRow(tx, table, entry.id, { archivedAt: input.archived ? Date.now() : null })) as AnyEntry;
  });
}

/** An item may only point at an entry of its own shop (the screen's ids are never trusted). */
export async function checkItemListEntry(db: DbClient, businessId: string, kind: ItemListKind, id: string | null | undefined) {
  if (!id) return;
  const table = TABLES[kind] as typeof brands;
  const [row] = await db
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.id, id), eq(table.businessId, businessId)));
  if (!row) throw new Error(`This ${NOUN[kind]} no longer exists.`);
}
