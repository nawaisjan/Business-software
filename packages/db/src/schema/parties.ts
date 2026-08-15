import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";
import { PARTY_TYPES } from "@business-suite/types";

/**
 * Customers and suppliers (khata). openingBalance is in paisa, positive = they owe you.
 * This is the seed value only — the live balance is always SUM(ledger_events) for the party,
 * never a mutated running total (see stock-ledger.ts / ledger-events.ts for why).
 */
export const parties = sqliteTable("parties", {
  id: id(),
  businessId: foreignId("business_id").notNull().references(() => businesses.id),
  name: text("name").notNull(),
  phone: text("phone"),
  type: text("type", { enum: PARTY_TYPES }).notNull(),
  address: text("address"),
  openingBalance: integer("opening_balance").notNull().default(0),
  creditLimit: integer("credit_limit"),
  createdAt: createdAt(),
});

export type Party = typeof parties.$inferSelect;
export type NewParty = typeof parties.$inferInsert;
