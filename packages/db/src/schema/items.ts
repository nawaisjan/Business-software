import { sqliteTable, text, integer, blob } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";
import { categories } from "./categories";
import { units } from "./units";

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
  businessId: foreignId("business_id").notNull().references(() => businesses.id),
  name: text("name").notNull(),
  sku: text("sku"),
  category: text("category"),
  unit: text("unit"),
  categoryId: foreignId("category_id").references(() => categories.id),
  unitId: foreignId("unit_id").references(() => units.id),
  secondaryUnitId: foreignId("secondary_unit_id").references(() => units.id),
  unitConversionFactor: integer("unit_conversion_factor"),
  salePrice: integer("sale_price").notNull(),
  purchasePrice: integer("purchase_price"),
  wholesalePrice: integer("wholesale_price"),
  minWholesaleQty: integer("min_wholesale_qty"),
  openingStock: integer("opening_stock").notNull().default(0),
  minStockAlert: integer("min_stock_alert"),
  hsnCode: text("hsn_code"),
  image: blob("image", { mode: "buffer" }),
  createdAt: createdAt(),
});

export type Item = typeof items.$inferSelect;
export type NewItem = typeof items.$inferInsert;
