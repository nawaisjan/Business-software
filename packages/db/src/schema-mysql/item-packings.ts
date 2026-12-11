// GENERATED from src/schema/item-packings.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint, index } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";
import { items } from "./items";
import { units } from "./units";

/**
 * Bigger packs an item is bought or sold in (plans/research/items-and-stock.md): "Carton = 12"
 * of the item's base unit. Stock is always counted in the base unit; a pack only multiplies.
 * A pack may have its own barcode (scanning it adds the whole pack) and price (else factor ×
 * the item's price). Archived, never deleted: bill lines keep their own copy of name and factor.
 */
export const itemPackings = mysqlTable(
  "item_packings",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    itemId: foreignId("item_id")
      .notNull()
      .references(() => items.id),
    unitId: foreignId("unit_id")
      .notNull()
      .references(() => units.id),
    /** How many base units are in one pack; at least 2. */
    factor: bigint("factor", { mode: "number" }).notNull(),
    barcode: varchar("barcode", { length: 255 }),
    /** Paisa per pack; NULL = factor × the item's sale price. */
    salePrice: bigint("sale_price", { mode: "number" }),
    archivedAt: bigint("archived_at", { mode: "number" }),
    createdAt: createdAt(),
    ...editStamps(),
  },
  (t) => ({
    itemIdx: index("item_packings_item_idx").on(t.itemId),
  }),
);

export type ItemPacking = typeof itemPackings.$inferSelect;
export type NewItemPacking = typeof itemPackings.$inferInsert;
