import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { MONEY_ENTRY_KINDS } from "@business-suite/types";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";
import { accounts } from "./accounts";
import { users } from "./users";

/** Money the shop borrowed, one row per lender; what's still owed is in the books (its own loan account). */
export const loans = sqliteTable("loans", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  lender: text("lender").notNull(),
  /** Paisa already owed when the shop started using the app (set on Starting balances). */
  startingOwed: integer("starting_owed").notNull().default(0),
  note: text("note"),
  archivedAt: integer("archived_at"),
  createdAt: createdAt(),
  ...editStamps(),
});

/**
 * Money moved by hand on Cash & Bank (plans/research/accounting.md, step 4): owner's money in or
 * out, a loan taken or repaid, other income, a counting correction. Its money effect is an
 * account_ledger row (refType "money_entry"); a wrong entry is voided, never edited or deleted.
 */
export const moneyEntries = sqliteTable(
  "money_entries",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    branchId: foreignId("branch_id").references(() => branches.id),
    /** The cash/bank account the money came into or went out of. */
    accountId: foreignId("account_id")
      .notNull()
      .references(() => accounts.id),
    kind: text("kind", { enum: MONEY_ENTRY_KINDS }).notNull(),
    /** Paisa moved, always positive (the kind says in or out). */
    amount: integer("amount").notNull(),
    /** "loan_repaid": paisa of the amount that was interest (a cost), the rest paid the loan off. */
    interest: integer("interest").notNull().default(0),
    loanId: foreignId("loan_id").references(() => loans.id),
    /** "other_income": its category ("Commission", "Rent received"…). */
    category: text("category"),
    note: text("note"),
    date: integer("date").notNull(),
    createdBy: foreignId("created_by").references(() => users.id),
    voidedAt: integer("voided_at"),
    createdAt: createdAt(),
    ...editStamps(),
  },
  (t) => ({
    businessDateIdx: index("money_entries_business_date_idx").on(t.businessId, t.date),
  }),
);

export type Loan = typeof loans.$inferSelect;
export type MoneyEntry = typeof moneyEntries.$inferSelect;

/**
 * A manual entry in the books (accountant tools, plans/research/accounting.md step 7). Its lines
 * live only in the journal (refType "manual_journal"); a mistake is undone, never edited.
 */
export const manualJournals = sqliteTable(
  "manual_journals",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    /** JV-A-000001: numbered per till like bills. */
    number: text("number").notNull(),
    date: integer("date").notNull(),
    note: text("note").notNull(),
    createdBy: foreignId("created_by").references(() => users.id),
    voidedAt: integer("voided_at"),
    voidReason: text("void_reason"),
    createdAt: createdAt(),
    ...editStamps(),
  },
  (t) => ({
    businessDateIdx: index("manual_journals_business_date_idx").on(t.businessId, t.date),
  }),
);

export type ManualJournal = typeof manualJournals.$inferSelect;
