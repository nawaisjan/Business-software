import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";
import { parties } from "./parties";
import { accounts } from "./accounts";
import { CHEQUE_STATUSES, PAYMENT_DIRECTIONS } from "@business-suite/types";

/**
 * Cheques received from ("in") or given to ("out") a party (plans/research/khata.md).
 * A pending cheque is a promise, not money: the khata and the bank move only when it clears,
 * through ledger_events + account_ledger rows with refType "cheque" and refId = this row.
 * A bounce after clearing posts reversal rows; the status here only records where it stands.
 */
export const cheques = sqliteTable("cheques", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  partyId: foreignId("party_id")
    .notNull()
    .references(() => parties.id),
  direction: text("direction", { enum: PAYMENT_DIRECTIONS }).notNull(),
  number: text("number").notNull(),
  bank: text("bank").notNull(),
  /** Paisa. */
  amount: integer("amount").notNull(),
  /** Start of the day written on the cheque; it can't clear before then. */
  chequeDate: integer("cheque_date").notNull(),
  status: text("status", { enum: CHEQUE_STATUSES }).notNull().default("pending"),
  /** The cash/bank account it cleared into (in) or out of (out); set when cleared. */
  accountId: foreignId("account_id").references(() => accounts.id),
  clearedAt: integer("cleared_at"),
  bouncedAt: integer("bounced_at"),
  bounceReason: text("bounce_reason"),
  note: text("note"),
  createdAt: createdAt(),
  ...editStamps(),
});

export type Cheque = typeof cheques.$inferSelect;
export type NewCheque = typeof cheques.$inferInsert;
