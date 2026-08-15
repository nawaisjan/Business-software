import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";

/**
 * Where stock physically lives. A business can have warehouses not tied to any
 * one shop (a central store feeding two branches), so branchId is optional.
 */
export const warehouses = sqliteTable("warehouses", {
  id: id(),
  businessId: foreignId("business_id").notNull().references(() => businesses.id),
  branchId: foreignId("branch_id").references(() => branches.id),
  name: text("name").notNull(),
  address: text("address"),
  createdAt: createdAt(),
});

export type Warehouse = typeof warehouses.$inferSelect;
export type NewWarehouse = typeof warehouses.$inferInsert;
