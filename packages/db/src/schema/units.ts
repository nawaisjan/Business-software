import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";

export const units = sqliteTable("units", {
  id: id(),
  businessId: foreignId("business_id").notNull().references(() => businesses.id),
  name: text("name").notNull(),
  createdAt: createdAt(),
});

export type Unit = typeof units.$inferSelect;
export type NewUnit = typeof units.$inferInsert;
