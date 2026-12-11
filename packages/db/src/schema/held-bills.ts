import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";
import { users } from "./users";

/**
 * Carts parked at the till ("hold bill") to serve the next customer, resumable by anyone
 * who can sell on this device (plans/research/held-bills.md). Working state, not a ledger:
 * resuming or discarding deletes the row. Device-local, never synced.
 */
export const heldBills = sqliteTable(
  "held_bills",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    /** Which screen it was held on ("sale" | "pos"), i.e. whose draft keys `data` holds. */
    screen: text("screen").notNull(),
    partyName: text("party_name"),
    itemCount: integer("item_count").notNull(),
    /** Paisa. */
    total: integer("total").notNull(),
    /** JSON of the screen's draft values at the moment it was held. */
    data: text("data").notNull(),
    heldBy: foreignId("held_by").references(() => users.id),
    heldByName: text("held_by_name"),
    createdAt: createdAt(),
  },
  (t) => ({
    businessScreenIdx: index("held_bills_business_screen_idx").on(t.businessId, t.screen),
  }),
);

export type HeldBill = typeof heldBills.$inferSelect;
