import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { WAREHOUSE_KINDS } from "@business-suite/types";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";

/**
 * Where stock physically lives: each branch has one "shop" (its tills sell from it) and any
 * number of godowns. The business's one "transit" place (no branch) holds stock on the way
 * between branches. Closed = archived_at (only when empty).
 */
export const warehouses = sqliteTable("warehouses", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  branchId: foreignId("branch_id").references(() => branches.id),
  name: text("name").notNull(),
  address: text("address"),
  kind: text("kind", { enum: WAREHOUSE_KINDS }).notNull().default("godown"),
  archivedAt: integer("archived_at"),
  createdAt: createdAt(),
  ...editStamps(),
});

export type Warehouse = typeof warehouses.$inferSelect;
export type NewWarehouse = typeof warehouses.$inferInsert;
