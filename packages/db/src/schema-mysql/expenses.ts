// GENERATED from src/schema/expenses.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint, index } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";
import { parties } from "./parties";
import { accounts } from "./accounts";
import { users } from "./users";

/**
 * Money spent running the shop (rent, electricity, tea…), already paid from an account
 * (plans/research/expenses.md). Its money effect is an account_ledger row (refType
 * "expense"); a wrong entry is voided with a reversal row, never edited or deleted.
 */
export const expenses = mysqlTable(
  "expenses",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    branchId: foreignId("branch_id").references(() => branches.id),
    /** Free text ("Rent", "Electricity & gas"…); maps to an expense account by name in Phase 6. */
    category: varchar("category", { length: 255 }).notNull(),
    /** Paisa. */
    amount: bigint("amount", { mode: "number" }).notNull(),
    /** Who it was paid to (optional). */
    partyId: foreignId("party_id").references(() => parties.id),
    /** The cash/bank account it was paid from. */
    accountId: foreignId("account_id").references(() => accounts.id),
    note: varchar("note", { length: 255 }),
    date: bigint("date", { mode: "number" }).notNull(),
    createdBy: foreignId("created_by").references(() => users.id),
    /** Set once when voided; the reversal row restores the account. */
    voidedAt: bigint("voided_at", { mode: "number" }),
    createdAt: createdAt(),
    ...editStamps(),
  },
  (t) => ({
    businessDateIdx: index("expenses_business_date_idx").on(t.businessId, t.date),
  }),
);

export type Expense = typeof expenses.$inferSelect;
export type NewExpense = typeof expenses.$inferInsert;
