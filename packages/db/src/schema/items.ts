import { sqliteTable, text, integer, blob } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId, editStamps, quantity } from "./_helpers";
import { businesses } from "./businesses";
import { categories } from "./categories";
import { units } from "./units";
import { taxTypes } from "./tax-types";
import { brands } from "./brands";

/**
 * Prices are in paisa (integer). openingStock/minStockAlert record what was entered
 * on the Add Item form for display/audit — the live stock number is always derived
 * from stock_ledger, per warehouse (see stock-ledger.ts).
 *
 * category/unit (free text) stay here unused going forward now that categoryId/unitId
 * exist — dropping them would be a destructive migration for zero benefit.
 *
 * image is a BLOB, not a file path: it must live inside the single .db file so the
 * existing whole-file Settings backup/restore keeps covering it — a separate image
 * file on disk would silently fall outside that backup.
 */
export const items = sqliteTable("items", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  name: text("name").notNull(),
  sku: text("sku"),
  category: text("category"),
  unit: text("unit"),
  categoryId: foreignId("category_id").references(() => categories.id),
  brandId: foreignId("brand_id").references(() => brands.id),
  unitId: foreignId("unit_id").references(() => units.id),
  secondaryUnitId: foreignId("secondary_unit_id").references(() => units.id),
  unitConversionFactor: integer("unit_conversion_factor"),
  salePrice: integer("sale_price").notNull(),
  purchasePrice: integer("purchase_price"),
  wholesalePrice: integer("wholesale_price"),
  minWholesaleQty: quantity("min_wholesale_qty"),
  openingStock: quantity("opening_stock").notNull().default(0),
  minStockAlert: quantity("min_stock_alert"),
  /** A service (repair, stitching, delivery charge): sold on bills but never has stock (plans/research/items-and-stock.md). */
  isService: integer("is_service", { mode: "boolean" }).notNull().default(false),
  hsnCode: text("hsn_code"),
  /** Sales tax type; empty = the shop's default type. Used only while the shop charges sales tax. */
  taxTypeId: foreignId("tax_type_id").references(() => taxTypes.id),
  image: blob("image", { mode: "buffer" }),
  /** Pinned to the till's Favourites tab (plans/research/pos-ui.md). Shop-wide, synced. */
  posFavourite: integer("pos_favourite", { mode: "boolean" }).notNull().default(false),
  /** Sold at every branch, new ones included, unless a branch says otherwise (item_branches). */
  allBranches: integer("all_branches", { mode: "boolean" }).notNull().default(true),
  /** Stock kept by batch and expiry (medicines), while the shop tracks batches (plans/research/batches-and-expiry.md). */
  hasBatch: integer("has_batch", { mode: "boolean" }).notNull().default(false),
  /**
   * A medicine's formula (salts and strengths), while the shop tracks formulas (plans/research/shop-types.md, 1b):
   * JSON `[{"salt":"Paracetamol","strength":"500mg"}]`, written only by core (inventory/formula.ts). NULL: none.
   * Kept on the item, not in a table of its own: changing it is one field, and synced rows are never deleted.
   */
  composition: text("composition"),
  /** The same formula as words ("Paracetamol 500mg + Caffeine 65mg"), for search and for showing under the name. */
  formula: text("formula"),
  /**
   * Deleted by the owner (Items → Delete): hidden from lists, the till, scanning and pickers, kept for
   * old bills and history. Never a real delete (synced rows are never deleted); Restore clears it.
   */
  deletedAt: integer("deleted_at"),
  createdAt: createdAt(),
  ...editStamps(),
});

export type Item = typeof items.$inferSelect;
export type NewItem = typeof items.$inferInsert;
