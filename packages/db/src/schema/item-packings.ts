import { integer, sqliteTable, text, index } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId, editStamps, quantity } from "./_helpers";
import { businesses } from "./businesses";
import { items } from "./items";
import { units } from "./units";

/**
 * Bigger packs an item is bought or sold in (plans/research/items-and-stock.md): "Carton = 12"
 * of the item's base unit. Stock is always counted in the base unit; a pack only multiplies.
 * A pack may have its own barcode (scanning it adds the whole pack) and price (else factor ×
 * the item's price). Archived, never deleted: bill lines keep their own copy of name and factor.
 */
export const itemPackings = sqliteTable(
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
    factor: quantity("factor").notNull(),
    barcode: text("barcode"),
    /** Paisa per pack; NULL = factor × the item's sale price. */
    salePrice: integer("sale_price"),
    archivedAt: integer("archived_at"),
    createdAt: createdAt(),
    ...editStamps(),
  },
  (t) => ({
    itemIdx: index("item_packings_item_idx").on(t.itemId),
  }),
);

export type ItemPacking = typeof itemPackings.$inferSelect;
export type NewItemPacking = typeof itemPackings.$inferInsert;
