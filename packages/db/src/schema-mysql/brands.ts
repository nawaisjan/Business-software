// GENERATED from src/schema/brands.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";

/** The shop's brands (plans/research/items-and-stock.md): a list items pick from. Archived, never deleted. */
export const brands = mysqlTable("brands", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  name: varchar("name", { length: 255 }).notNull(),
  archivedAt: bigint("archived_at", { mode: "number" }),
  createdAt: createdAt(),
  ...editStamps(),
});

export type Brand = typeof brands.$inferSelect;
export type NewBrand = typeof brands.$inferInsert;
