import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";
import { parties } from "./parties";

/**
 * APPEND-ONLY. A party's khata balance = SUM(amountDelta) WHERE partyId matches
 * (positive = they owe the business, negative = the business owes them).
 * Never store/mutate a running "balance" column — see stock-ledger.ts for why.
 */
export const ledgerEvents = sqliteTable("ledger_events", {
  id: id(),
  businessId: foreignId("business_id").notNull().references(() => businesses.id),
  partyId: foreignId("party_id").notNull().references(() => parties.id),
  amountDelta: integer("amount_delta").notNull(),
  refType: text("ref_type"),
  refId: text("ref_id"),
  deviceId: text("device_id"),
  createdAt: createdAt(),
});

export type LedgerEvent = typeof ledgerEvents.$inferSelect;
export type NewLedgerEvent = typeof ledgerEvents.$inferInsert;
