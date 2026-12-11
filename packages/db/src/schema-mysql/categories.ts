// GENERATED from src/schema/categories.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint, type AnyMySqlColumn } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";

export const categories = mysqlTable("categories", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  name: varchar("name", { length: 255 }).notNull(),
  /** One level of grouping: "Tea" under "Grocery" (a department is just a parent category). */
  parentId: foreignId("parent_id").references((): AnyMySqlColumn => categories.id),
  archivedAt: bigint("archived_at", { mode: "number" }),
  createdAt: createdAt(),
  ...editStamps(),
});

export type Category = typeof categories.$inferSelect;
export type NewCategory = typeof categories.$inferInsert;
