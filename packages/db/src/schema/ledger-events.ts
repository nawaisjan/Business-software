import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";
import { parties } from "./parties";

/**
 * APPEND-ONLY. A party's khata balance = SUM(amountDelta) WHERE partyId matches
 * (positive = they owe the business, negative = the business owes them).
 * Never store/mutate a running "balance" column — see stock-ledger.ts for why.
 */
export const ledgerEvents = sqliteTable(
  "ledger_events",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    partyId: foreignId("party_id")
      .notNull()
      .references(() => parties.id),
    amountDelta: integer("amount_delta").notNull(),
    refType: text("ref_type"),
    refId: text("ref_id"),
    deviceId: text("device_id"),
    /** Free-text note the user typed on a You Gave / You Got payment (nullable). */
    note: text("note"),
    /** An edited payment's new entry points at the entry it replaced (undone in the same save); null otherwise. */
    replacesId: text("replaces_id"),
    createdAt: createdAt(),
  },
  (t) => ({
    refIdx: index("ledger_events_ref_idx").on(t.refType, t.refId),
  }),
);

export type LedgerEvent = typeof ledgerEvents.$inferSelect;
export type NewLedgerEvent = typeof ledgerEvents.$inferInsert;
