// GENERATED from src/schema/accounts.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint, index } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { ACCOUNT_TYPES } from "@business-suite/types";
import { businesses } from "./businesses";
import { branches } from "./branches";

/** Cash in hand, bank and wallet (JazzCash, Easypaisa…) accounts for the Cash & Bank screen. */
export const accounts = mysqlTable("accounts", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  branchId: foreignId("branch_id").references(() => branches.id),
  name: varchar("name", { length: 255 }).notNull(),
  type: varchar("type", { length: 32, enum: ACCOUNT_TYPES }).notNull(),
  openingBalance: bigint("opening_balance", { mode: "number" }).notNull().default(0),
  /** Optional, shown on the account (and on bills later): IBAN, account or wallet number. */
  accountNumber: varchar("account_number", { length: 255 }),
  /** Closed: kept for history, hidden from pickers; no new money in or out. */
  archivedAt: bigint("archived_at", { mode: "number" }),
  createdAt: createdAt(),
  ...editStamps(),
});

/**
 * APPEND-ONLY, same pattern as stock_ledger / ledger_events — an account's balance
 * is always SUM(amountDelta) WHERE accountId matches, never a mutated column.
 */
export const accountLedger = mysqlTable(
  "account_ledger",
  {
    id: id(),
    accountId: foreignId("account_id")
      .notNull()
      .references(() => accounts.id),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    amountDelta: bigint("amount_delta", { mode: "number" }).notNull(),
    reason: varchar("reason", { length: 255 }).notNull(),
    refType: varchar("ref_type", { length: 255 }),
    refId: varchar("ref_id", { length: 255 }),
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
