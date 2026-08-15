import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";

/**
 * Prices are in paisa (integer). openingStock/minStockAlert record what was entered
 * on the Add Item form for display/audit — the live stock number is always derived
 * from stock_ledger, per warehouse (see stock-ledger.ts).
 */
export const items = sqliteTable("items", {
  id: id(),
  businessId: foreignId("business_id").notNull().references(() => businesses.id),
  name: text("name").notNull(),
  sku: text("sku"),
  category: text("category"),
  unit: text("unit"),
  salePrice: integer("sale_price").notNull(),
  purchasePrice: integer("purchase_price"),
  openingStock: integer("opening_stock").notNull().default(0),
  minStockAlert: integer("min_stock_alert"),
  hsnCode: text("hsn_code"),
  createdAt: createdAt(),
});

export type Item = typeof items.$inferSelect;
export type NewItem = typeof items.$inferInsert;
