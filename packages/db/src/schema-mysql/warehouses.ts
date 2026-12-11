// GENERATED from src/schema/warehouses.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint } from "drizzle-orm/mysql-core";
import { WAREHOUSE_KINDS } from "@business-suite/types";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";

/**
 * Where stock physically lives: each branch has one "shop" (its tills sell from it) and any
 * number of godowns. The business's one "transit" place (no branch) holds stock on the way
 * between branches. Closed = archived_at (only when empty).
 */
export const warehouses = mysqlTable("warehouses", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  branchId: foreignId("branch_id").references(() => branches.id),
  name: varchar("name", { length: 255 }).notNull(),
  address: varchar("address", { length: 255 }),
  kind: varchar("kind", { length: 32, enum: WAREHOUSE_KINDS }).notNull().default("godown"),
  archivedAt: bigint("archived_at", { mode: "number" }),
  createdAt: createdAt(),
  ...editStamps(),
});

export type Warehouse = typeof warehouses.$inferSelect;
export type NewWarehouse = typeof warehouses.$inferInsert;
