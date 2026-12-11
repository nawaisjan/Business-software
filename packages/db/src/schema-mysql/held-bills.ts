// GENERATED from src/schema/held-bills.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, mediumtext, bigint, index } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";
import { users } from "./users";

/**
 * Carts parked at the till ("hold bill") to serve the next customer, resumable by anyone
 * who can sell on this device (plans/research/held-bills.md). Working state, not a ledger:
 * resuming or discarding deletes the row. Device-local, never synced.
 */
export const heldBills = mysqlTable(
  "held_bills",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    /** Which screen it was held on ("sale" | "pos"), i.e. whose draft keys `data` holds. */
    screen: varchar("screen", { length: 255 }).notNull(),
    partyName: varchar("party_name", { length: 255 }),
    itemCount: bigint("item_count", { mode: "number" }).notNull(),
    /** Paisa. */
    total: bigint("total", { mode: "number" }).notNull(),
    /** JSON of the screen's draft values at the moment it was held. */
    data: mediumtext("data").notNull(),
    heldBy: foreignId("held_by").references(() => users.id),
    heldByName: varchar("held_by_name", { length: 255 }),
    createdAt: createdAt(),
  },
  (t) => ({
    businessScreenIdx: index("held_bills_business_screen_idx").on(t.businessId, t.screen),
  }),
);

export type HeldBill = typeof heldBills.$inferSelect;
