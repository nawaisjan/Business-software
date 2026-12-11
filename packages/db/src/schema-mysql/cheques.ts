// GENERATED from src/schema/cheques.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint } from "drizzle-orm/mysql-core";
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
export const cheques = mysqlTable("cheques", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  partyId: foreignId("party_id")
    .notNull()
    .references(() => parties.id),
  direction: varchar("direction", { length: 32, enum: PAYMENT_DIRECTIONS }).notNull(),
  number: varchar("number", { length: 255 }).notNull(),
  bank: varchar("bank", { length: 255 }).notNull(),
  /** Paisa. */
  amount: bigint("amount", { mode: "number" }).notNull(),
  /** Start of the day written on the cheque; it can't clear before then. */
  chequeDate: bigint("cheque_date", { mode: "number" }).notNull(),
  status: varchar("status", { length: 32, enum: CHEQUE_STATUSES }).notNull().default("pending"),
  /** The cash/bank account it cleared into (in) or out of (out); set when cleared. */
  accountId: foreignId("account_id").references(() => accounts.id),
  clearedAt: bigint("cleared_at", { mode: "number" }),
  bouncedAt: bigint("bounced_at", { mode: "number" }),
  bounceReason: varchar("bounce_reason", { length: 255 }),
  note: varchar("note", { length: 255 }),
  createdAt: createdAt(),
  ...editStamps(),
});

export type Cheque = typeof cheques.$inferSelect;
export type NewCheque = typeof cheques.$inferInsert;
