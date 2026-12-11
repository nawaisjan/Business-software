import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";

/**
 * A shop / outlet of the business (plans/research/branches.md). Most businesses have exactly one;
 * the oldest is the main branch. Each has its own tills (devices.branch_id), staff, stock places
 * (warehouses: one "shop" plus any godowns) and cash drawer (accounts.branch_id). Closed = archived_at.
 */
export const branches = sqliteTable("branches", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  name: text("name").notNull(),
  address: text("address"),
  phone: text("phone"),
  archivedAt: integer("archived_at"),
  createdAt: createdAt(),
  ...editStamps(),
});

export type Branch = typeof branches.$inferSelect;
export type NewBranch = typeof branches.$inferInsert;
