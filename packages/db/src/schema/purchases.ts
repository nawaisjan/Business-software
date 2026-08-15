import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";
import { warehouses } from "./warehouses";
import { parties } from "./parties";
import { items } from "./items";
import { PAYMENT_STATUSES, SYNC_STATUSES } from "@business-suite/types";

export const purchases = sqliteTable("purchases", {
  id: id(),
  businessId: foreignId("business_id").notNull().references(() => businesses.id),
  branchId: foreignId("branch_id").references(() => branches.id),
  warehouseId: foreignId("warehouse_id").references(() => warehouses.id),
  billNumber: text("bill_number"),
  partyId: foreignId("party_id").references(() => parties.id),
  date: integer("date").notNull(),
  total: integer("total").notNull(),
  paymentStatus: text("payment_status", { enum: PAYMENT_STATUSES }).notNull().default("unpaid"),
  syncStatus: text("sync_status", { enum: SYNC_STATUSES }).notNull().default("pending"),
  createdAt: createdAt(),
});

export const purchaseItems = sqliteTable("purchase_items", {
  id: id(),
  purchaseId: foreignId("purchase_id").notNull().references(() => purchases.id),
  itemId: foreignId("item_id").notNull().references(() => items.id),
  qty: integer("qty").notNull(),
  unitCost: integer("unit_cost").notNull(),
  lineTotal: integer("line_total").notNull(),
});

export type Purchase = typeof purchases.$inferSelect;
export type NewPurchase = typeof purchases.$inferInsert;
export type PurchaseItem = typeof purchaseItems.$inferSelect;
export type NewPurchaseItem = typeof purchaseItems.$inferInsert;
