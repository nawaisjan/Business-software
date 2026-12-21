// GENERATED from src/schema/ledger-events.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint, index } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";
import { parties } from "./parties";

/**
 * APPEND-ONLY. A party's khata balance = SUM(amountDelta) WHERE partyId matches
 * (positive = they owe the business, negative = the business owes them).
 * Never store/mutate a running "balance" column — see stock-ledger.ts for why.
 */
export const ledgerEvents = mysqlTable(
  "ledger_events",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    partyId: foreignId("party_id")
      .notNull()
      .references(() => parties.id),
    amountDelta: bigint("amount_delta", { mode: "number" }).notNull(),
    refType: varchar("ref_type", { length: 255 }),
    refId: varchar("ref_id", { length: 255 }),
    deviceId: varchar("device_id", { length: 255 }),
    /** Free-text note the user typed on a You Gave / You Got payment (nullable). */
    note: varchar("note", { length: 255 }),
    /** An edited payment's new entry points at the entry it replaced (undone in the same save); null otherwise. */
    replacesId: varchar("replaces_id", { length: 255 }),
    createdAt: createdAt(),
  },
  (t) => ({
    refIdx: index("ledger_events_ref_idx").on(t.refType, t.refId),
  }),
);

export type LedgerEvent = typeof ledgerEvents.$inferSelect;
export type NewLedgerEvent = typeof ledgerEvents.$inferInsert;
