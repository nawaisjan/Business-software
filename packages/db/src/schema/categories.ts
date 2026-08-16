import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";

export const categories = sqliteTable("categories", {
  id: id(),
  businessId: foreignId("business_id").notNull().references(() => businesses.id),
  name: text("name").notNull(),
  createdAt: createdAt(),
});

export type Category = typeof categories.$inferSelect;
export type NewCategory = typeof categories.$inferInsert;
