import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";

/** A shop / outlet belonging to a single business. Most businesses have exactly one. */
export const branches = sqliteTable("branches", {
  id: id(),
  businessId: foreignId("business_id").notNull().references(() => businesses.id),
  name: text("name").notNull(),
  address: text("address"),
  createdAt: createdAt(),
});

export type Branch = typeof branches.$inferSelect;
export type NewBranch = typeof branches.$inferInsert;
