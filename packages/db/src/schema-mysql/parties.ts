// GENERATED from src/schema/parties.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint, boolean } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";
import { PARTY_TYPES, PROVINCES } from "@business-suite/types";

/**
 * Customers and suppliers (khata). openingBalance is in paisa, positive = they owe you.
 * This is the seed value only — the live balance is always SUM(ledger_events) for the party,
 * never a mutated running total (see stock-ledger.ts / ledger-events.ts for why).
 */
export const parties = mysqlTable("parties", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  name: varchar("name", { length: 255 }).notNull(),
  phone: varchar("phone", { length: 255 }),
  type: varchar("type", { length: 32, enum: PARTY_TYPES }).notNull(),
  address: varchar("address", { length: 255 }),
  /** NTN (1234567-8) or CNIC (12345-1234567-1); null = not given. Printed on tax invoices and the sales tax registers. */
  taxId: varchar("tax_id", { length: 255 }),
  /** Sales tax registration number; a customer with one is "registered" (no further tax on their bills). */
  strn: varchar("strn", { length: 255 }),
  /** FBR province; null = not given (the business's own is used). */
  province: varchar("province", { length: 32, enum: PROVINCES }),
  /** Add advance income tax (s.236H) to this customer's bills, at the business's rate. For retailers. */
  advanceTax: boolean("advance_tax").notNull().default(false),
  openingBalance: bigint("opening_balance", { mode: "number" }).notNull().default(0),
  /** Paisa; null = no limit. Going over only warns (plans/research/credit-control.md). */
  creditLimit: bigint("credit_limit", { mode: "number" }),
  /** Payment terms in days; null = the shop's default_credit_days. */
  creditDays: bigint("credit_days", { mode: "number" }),
  /** Free-text area or route ("Saddar", "Route 3") for collection rounds; null = no area. */
  area: varchar("area", { length: 255 }),
  /** The party asked not to get payment reminders. */
  remindersOff: boolean("reminders_off").notNull().default(false),
  /** When a payment reminder was last sent (WhatsApp or copied); null = never. */
  lastRemindedAt: bigint("last_reminded_at", { mode: "number" }),
  /**
   * When the party was deleted (Customers/Suppliers → select → Delete; only at a zero balance): hidden from
   * the lists, pickers and import matching, kept on old bills and history. Never a real delete (synced
   * rows are never deleted); Restore clears it.
   */
  deletedAt: bigint("deleted_at", { mode: "number" }),
  createdAt: createdAt(),
  ...editStamps(),
});

export type Party = typeof parties.$inferSelect;
export type NewParty = typeof parties.$inferInsert;
