// GENERATED from src/schema/money.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint, index } from "drizzle-orm/mysql-core";
import { MONEY_ENTRY_KINDS } from "@business-suite/types";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";
import { accounts } from "./accounts";
import { users } from "./users";

/** Money the shop borrowed, one row per lender; what's still owed is in the books (its own loan account). */
export const loans = mysqlTable("loans", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  lender: varchar("lender", { length: 255 }).notNull(),
  /** Paisa already owed when the shop started using the app (set on Starting balances). */
  startingOwed: bigint("starting_owed", { mode: "number" }).notNull().default(0),
  note: varchar("note", { length: 255 }),
  archivedAt: bigint("archived_at", { mode: "number" }),
  createdAt: createdAt(),
  ...editStamps(),
});

/**
 * Money moved by hand on Cash & Bank (plans/research/accounting.md, step 4): owner's money in or
 * out, a loan taken or repaid, other income, a counting correction. Its money effect is an
 * account_ledger row (refType "money_entry"); a wrong entry is voided, never edited or deleted.
 */
export const moneyEntries = mysqlTable(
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
    kind: varchar("kind", { length: 32, enum: MONEY_ENTRY_KINDS }).notNull(),
    /** Paisa moved, always positive (the kind says in or out). */
    amount: bigint("amount", { mode: "number" }).notNull(),
    /** "loan_repaid": paisa of the amount that was interest (a cost), the rest paid the loan off. */
    interest: bigint("interest", { mode: "number" }).notNull().default(0),
    loanId: foreignId("loan_id").references(() => loans.id),
    /** "other_income": its category ("Commission", "Rent received"…). */
    category: varchar("category", { length: 255 }),
    note: varchar("note", { length: 255 }),
    date: bigint("date", { mode: "number" }).notNull(),
    createdBy: foreignId("created_by").references(() => users.id),
    voidedAt: bigint("voided_at", { mode: "number" }),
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
export const manualJournals = mysqlTable(
  "manual_journals",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    /** JV-A-000001: numbered per till like bills. */
    number: varchar("number", { length: 255 }).notNull(),
    date: bigint("date", { mode: "number" }).notNull(),
    note: varchar("note", { length: 255 }).notNull(),
    createdBy: foreignId("created_by").references(() => users.id),
    voidedAt: bigint("voided_at", { mode: "number" }),
    voidReason: varchar("void_reason", { length: 255 }),
    createdAt: createdAt(),
    ...editStamps(),
  },
  (t) => ({
    businessDateIdx: index("manual_journals_business_date_idx").on(t.businessId, t.date),
  }),
);

export type ManualJournal = typeof manualJournals.$inferSelect;
