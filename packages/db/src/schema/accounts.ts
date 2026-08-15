import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";

export const ACCOUNT_TYPES = ["cash", "bank"] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

/** Cash-in-hand and bank accounts for the Cash & Bank screen. */
export const accounts = sqliteTable("accounts", {
  id: id(),
  businessId: foreignId("business_id").notNull().references(() => businesses.id),
  branchId: foreignId("branch_id").references(() => branches.id),
  name: text("name").notNull(),
  type: text("type", { enum: ACCOUNT_TYPES }).notNull(),
  openingBalance: integer("opening_balance").notNull().default(0),
  createdAt: createdAt(),
});

/**
 * APPEND-ONLY, same pattern as stock_ledger / ledger_events — an account's balance
 * is always SUM(amountDelta) WHERE accountId matches, never a mutated column.
 */
export const accountLedger = sqliteTable("account_ledger", {
  id: id(),
  accountId: foreignId("account_id").notNull().references(() => accounts.id),
  businessId: foreignId("business_id").notNull().references(() => businesses.id),
  amountDelta: integer("amount_delta").notNull(),
  reason: text("reason").notNull(),
  refType: text("ref_type"),
  refId: text("ref_id"),
  createdAt: createdAt(),
});

export type Account = typeof accounts.$inferSelect;
export type NewAccount = typeof accounts.$inferInsert;
export type AccountLedgerEntry = typeof accountLedger.$inferSelect;
export type NewAccountLedgerEntry = typeof accountLedger.$inferInsert;
