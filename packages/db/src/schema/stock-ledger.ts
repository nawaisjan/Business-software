import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";
import { warehouses } from "./warehouses";
import { items } from "./items";
import { STOCK_LEDGER_REASONS } from "@business-suite/types";

/**
 * APPEND-ONLY. Never UPDATE or DELETE a row here, ever.
 * Current stock for an item in a warehouse = SUM(changeQty) WHERE itemId + warehouseId match.
 * This is what makes two offline devices safe to both sell the same item while disconnected —
 * replaying both devices' events after reconnecting just adds more rows; nothing overwrites
 * anything, so there's no "last write wins" data loss. See §7 of the project brief.
 */
export const stockLedger = sqliteTable("stock_ledger", {
  id: id(),
  businessId: foreignId("business_id").notNull().references(() => businesses.id),
  warehouseId: foreignId("warehouse_id").notNull().references(() => warehouses.id),
  itemId: foreignId("item_id").notNull().references(() => items.id),
  changeQty: integer("change_qty").notNull(),
  reason: text("reason", { enum: STOCK_LEDGER_REASONS }).notNull(),
  refType: text("ref_type"),
  refId: text("ref_id"),
  createdAt: createdAt(),
});

export type StockLedgerEntry = typeof stockLedger.$inferSelect;
export type NewStockLedgerEntry = typeof stockLedger.$inferInsert;
