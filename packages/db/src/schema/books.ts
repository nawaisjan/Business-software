import { sqliteTable, text, integer, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import { LEDGER_ACCOUNT_ROLES, LEDGER_ACCOUNT_TYPES } from "@business-suite/types";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";
import { accounts } from "./accounts";
import { parties } from "./parties";
import { users } from "./users";
import { branches } from "./branches";

/**
 * The books (plans/research/accounting.md): the shop's chart of accounts and its double-entry
 * journal, written in the background by every sale, purchase, payment and stock change.
 * Shopkeepers never see these words; reports read them.
 */
export const ledgerAccounts = sqliteTable("ledger_accounts", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  name: text("name").notNull(),
  type: text("type", { enum: LEDGER_ACCOUNT_TYPES }).notNull(),
  /** What the app posts here (null: an account the owner added). */
  role: text("role", { enum: LEDGER_ACCOUNT_ROLES }),
  /** role "cash_bank": the cash/bank account it mirrors. */
  accountId: foreignId("account_id").references(() => accounts.id),
  archivedAt: integer("archived_at"),
  createdAt: createdAt(),
  ...editStamps(),
});

/** One posting: a document's effect on the books. Never edited; a void posts its mirror. */
export const journalEntries = sqliteTable(
  "journal_entries",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    /** The document's date (Unix ms), which decides the period it counts in. */
    date: integer("date").notNull(),
    /** The document it comes from (same names as the ledgers' refType/refId). */
    refType: text("ref_type").notNull(),
    refId: text("ref_id"),
    /** A mirror entry (void, edit, delete): the entry it undoes. */
    reversesId: text("reverses_id"),
    memo: text("memo"),
    createdBy: foreignId("created_by").references(() => users.id),
    /**
     * The branch the entry belongs to (plans/research/branches.md, B4): its document's branch, else
     * the branch of the stock place or cash drawer it moved; null = the whole business (a bank
     * transfer, a supplier paid from the bank, an entry by hand).
     */
    branchId: foreignId("branch_id").references(() => branches.id),
    createdAt: createdAt(),
  },
  (t) => ({
    refIdx: index("journal_entries_ref_idx").on(t.refType, t.refId),
    dateIdx: index("journal_entries_business_date_idx").on(t.businessId, t.date),
    branchIdx: index("journal_entries_branch_idx").on(t.businessId, t.branchId),
  }),
);

/** A line of an entry: + debit, − credit, in paisa. The lines of an entry add up to zero. */
export const journalLines = sqliteTable(
  "journal_lines",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    entryId: foreignId("entry_id")
      .notNull()
      .references(() => journalEntries.id),
    position: integer("position").notNull().default(0),
    /** Copied from the entry so reports scan one table by (business, account, date). */
    date: integer("date").notNull(),
    ledgerAccountId: foreignId("ledger_account_id")
      .notNull()
      .references(() => ledgerAccounts.id),
    partyId: foreignId("party_id").references(() => parties.id),
    amount: integer("amount").notNull(),
    /** The stock, khata or cash/bank ledger row this line posts (each is posted once). */
    sourceRowId: text("source_row_id"),
  },
  (t) => ({
    accountDateIdx: index("journal_lines_account_date_idx").on(t.businessId, t.ledgerAccountId, t.date),
    entryIdx: index("journal_lines_entry_idx").on(t.entryId),
    partyIdx: index("journal_lines_party_idx").on(t.partyId),
    sourceIdx: uniqueIndex("journal_lines_source_row_idx").on(t.sourceRowId),
  }),
);

export type LedgerAccount = typeof ledgerAccounts.$inferSelect;
export type JournalEntry = typeof journalEntries.$inferSelect;
export type JournalLine = typeof journalLines.$inferSelect;
