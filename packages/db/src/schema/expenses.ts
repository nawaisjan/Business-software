import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";
import { parties } from "./parties";

export const expenses = sqliteTable("expenses", {
  id: id(),
  businessId: foreignId("business_id").notNull().references(() => businesses.id),
  branchId: foreignId("branch_id").references(() => branches.id),
  category: text("category").notNull(),
  amount: integer("amount").notNull(),
  partyId: foreignId("party_id").references(() => parties.id),
  date: integer("date").notNull(),
  createdAt: createdAt(),
});

export type Expense = typeof expenses.$inferSelect;
export type NewExpense = typeof expenses.$inferInsert;
