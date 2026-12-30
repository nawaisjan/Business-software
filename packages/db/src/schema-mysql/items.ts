// GENERATED from src/schema/items.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, mediumtext, bigint, boolean } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId, editStamps, longblob } from "./_helpers";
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
export const items = mysqlTable("items", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  name: varchar("name", { length: 255 }).notNull(),
  sku: varchar("sku", { length: 255 }),
  category: varchar("category", { length: 255 }),
  unit: varchar("unit", { length: 255 }),
  categoryId: foreignId("category_id").references(() => categories.id),
  brandId: foreignId("brand_id").references(() => brands.id),
  unitId: foreignId("unit_id").references(() => units.id),
  secondaryUnitId: foreignId("secondary_unit_id").references(() => units.id),
  unitConversionFactor: bigint("unit_conversion_factor", { mode: "number" }),
  salePrice: bigint("sale_price", { mode: "number" }).notNull(),
  purchasePrice: bigint("purchase_price", { mode: "number" }),
  wholesalePrice: bigint("wholesale_price", { mode: "number" }),
  minWholesaleQty: bigint("min_wholesale_qty", { mode: "number" }),
  openingStock: bigint("opening_stock", { mode: "number" }).notNull().default(0),
  minStockAlert: bigint("min_stock_alert", { mode: "number" }),
  /** A service (repair, stitching, delivery charge): sold on bills but never has stock (plans/research/items-and-stock.md). */
  isService: boolean("is_service").notNull().default(false),
  hsnCode: varchar("hsn_code", { length: 255 }),
  /** Sales tax type; empty = the shop's default type. Used only while the shop charges sales tax. */
  taxTypeId: foreignId("tax_type_id").references(() => taxTypes.id),
  image: longblob("image"),
  /** Pinned to the till's Favourites tab (plans/research/pos-ui.md). Shop-wide, synced. */
  posFavourite: boolean("pos_favourite").notNull().default(false),
  /** Sold at every branch, new ones included, unless a branch says otherwise (item_branches). */
  allBranches: boolean("all_branches").notNull().default(true),
  /** Stock kept by batch and expiry (medicines), while the shop tracks batches (plans/research/batches-and-expiry.md). */
  hasBatch: boolean("has_batch").notNull().default(false),
  /**
   * A medicine's formula (salts and strengths), while the shop tracks formulas (plans/research/shop-types.md, 1b):
   * JSON `[{"salt":"Paracetamol","strength":"500mg"}]`, written only by core (inventory/formula.ts). NULL: none.
   * Kept on the item, not in a table of its own: changing it is one field, and synced rows are never deleted.
   */
  composition: mediumtext("composition"),
  /** The same formula as words ("Paracetamol 500mg + Caffeine 65mg"), for search and for showing under the name. */
  formula: mediumtext("formula"),
  /**
   * Deleted by the owner (Items → Delete): hidden from lists, the till, scanning and pickers, kept for
   * old bills and history. Never a real delete (synced rows are never deleted); Restore clears it.
   */
  deletedAt: bigint("deleted_at", { mode: "number" }),
  createdAt: createdAt(),
  ...editStamps(),
});

export type Item = typeof items.$inferSelect;
export type NewItem = typeof items.$inferInsert;
