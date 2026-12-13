import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";
import { PARTY_TYPES, PROVINCES } from "@business-suite/types";

/**
 * Customers and suppliers (khata). openingBalance is in paisa, positive = they owe you.
 * This is the seed value only — the live balance is always SUM(ledger_events) for the party,
 * never a mutated running total (see stock-ledger.ts / ledger-events.ts for why).
 */
export const parties = sqliteTable("parties", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  name: text("name").notNull(),
  phone: text("phone"),
  type: text("type", { enum: PARTY_TYPES }).notNull(),
  address: text("address"),
  /** NTN (1234567-8) or CNIC (12345-1234567-1); null = not given. Printed on tax invoices and the sales tax registers. */
  taxId: text("tax_id"),
  /** Sales tax registration number; a customer with one is "registered" (no further tax on their bills). */
  strn: text("strn"),
  /** FBR province; null = not given (the business's own is used). */
  province: text("province", { enum: PROVINCES }),
  /** Add advance income tax (s.236H) to this customer's bills, at the business's rate. For retailers. */
  advanceTax: integer("advance_tax", { mode: "boolean" }).notNull().default(false),
  openingBalance: integer("opening_balance").notNull().default(0),
  /** Paisa; null = no limit. Going over only warns (plans/research/credit-control.md). */
  creditLimit: integer("credit_limit"),
  /** Payment terms in days; null = the shop's default_credit_days. */
  creditDays: integer("credit_days"),
  /** Free-text area or route ("Saddar", "Route 3") for collection rounds; null = no area. */
  area: text("area"),
  /** The party asked not to get payment reminders. */
  remindersOff: integer("reminders_off", { mode: "boolean" }).notNull().default(false),
  /** When a payment reminder was last sent (WhatsApp or copied); null = never. */
  lastRemindedAt: integer("last_reminded_at"),
  /**
   * When the party was deleted (Customers/Suppliers → select → Delete; only at a zero balance): hidden from
   * the lists, pickers and import matching, kept on old bills and history. Never a real delete (synced
   * rows are never deleted); Restore clears it.
   */
  deletedAt: integer("deleted_at"),
  createdAt: createdAt(),
  ...editStamps(),
});

export type Party = typeof parties.$inferSelect;
export type NewParty = typeof parties.$inferInsert;
