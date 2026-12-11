import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { ACCOUNT_TYPES } from "@business-suite/types";
import { businesses } from "./businesses";
import { branches } from "./branches";

/** Cash in hand, bank and wallet (JazzCash, Easypaisa…) accounts for the Cash & Bank screen. */
export const accounts = sqliteTable("accounts", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  branchId: foreignId("branch_id").references(() => branches.id),
  name: text("name").notNull(),
  type: text("type", { enum: ACCOUNT_TYPES }).notNull(),
  openingBalance: integer("opening_balance").notNull().default(0),
  /** Optional, shown on the account (and on bills later): IBAN, account or wallet number. */
  accountNumber: text("account_number"),
  /** Closed: kept for history, hidden from pickers; no new money in or out. */
  archivedAt: integer("archived_at"),
  createdAt: createdAt(),
  ...editStamps(),
});

/**
 * APPEND-ONLY, same pattern as stock_ledger / ledger_events — an account's balance
 * is always SUM(amountDelta) WHERE accountId matches, never a mutated column.
 */
export const accountLedger = sqliteTable(
  "account_ledger",
  {
    id: id(),
    accountId: foreignId("account_id")
      .notNull()
      .references(() => accounts.id),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    amountDelta: integer("amount_delta").notNull(),
    reason: text("reason").notNull(),
    refType: text("ref_type"),
    refId: text("ref_id"),
    createdAt: createdAt(),
  },
  (t) => ({
    refIdx: index("account_ledger_ref_idx").on(t.refType, t.refId),
  }),
);

export type Account = typeof accounts.$inferSelect;
export type NewAccount = typeof accounts.$inferInsert;
export type AccountLedgerEntry = typeof accountLedger.$inferSelect;
export type NewAccountLedgerEntry = typeof accountLedger.$inferInsert;
