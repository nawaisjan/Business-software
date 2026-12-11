import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";

/** The shop's brands (plans/research/items-and-stock.md): a list items pick from. Archived, never deleted. */
export const brands = sqliteTable("brands", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  name: text("name").notNull(),
  archivedAt: integer("archived_at"),
  createdAt: createdAt(),
  ...editStamps(),
});

export type Brand = typeof brands.$inferSelect;
export type NewBrand = typeof brands.$inferInsert;
