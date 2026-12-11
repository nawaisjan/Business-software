// GENERATED from src/schema/branches.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";

/**
 * A shop / outlet of the business (plans/research/branches.md). Most businesses have exactly one;
 * the oldest is the main branch. Each has its own tills (devices.branch_id), staff, stock places
 * (warehouses: one "shop" plus any godowns) and cash drawer (accounts.branch_id). Closed = archived_at.
 */
export const branches = mysqlTable("branches", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  name: varchar("name", { length: 255 }).notNull(),
  address: varchar("address", { length: 255 }),
  phone: varchar("phone", { length: 255 }),
  archivedAt: bigint("archived_at", { mode: "number" }),
  createdAt: createdAt(),
  ...editStamps(),
});

export type Branch = typeof branches.$inferSelect;
export type NewBranch = typeof branches.$inferInsert;
