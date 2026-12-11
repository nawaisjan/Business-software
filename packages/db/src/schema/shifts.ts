import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";
import { accounts } from "./accounts";
import { users } from "./users";

/**
 * A till shift (plans/research/shifts.md): opened with a counted float, closed with a blind
 * count. Cash differences at open/close are posted as account_ledger rows (refType
 * "shift_open" / "shift_close", refId = this shift), so the books always match the drawer.
 * The closing figures are written once, when the shift closes (the Z report).
 */
export const shifts = sqliteTable(
  "shifts",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    /** Till this shift belongs to (one open shift per device). */
    deviceCode: text("device_code").notNull(),
    /** The cash drawer's account. */
    cashAccountId: foreignId("cash_account_id")
      .notNull()
      .references(() => accounts.id),
    openedBy: foreignId("opened_by").references(() => users.id),
    openedByName: text("opened_by_name"),
    openedAt: integer("opened_at").notNull(),
    /** Paisa counted at open, and what the books said then. */
    openingCounted: integer("opening_counted").notNull(),
    openingExpected: integer("opening_expected").notNull(),
    closedBy: foreignId("closed_by").references(() => users.id),
    closedByName: text("closed_by_name"),
    closedAt: integer("closed_at"),
    /** Paisa: counted at close, expected at close, counted − expected (negative = short). */
    closingCounted: integer("closing_counted"),
    closingExpected: integer("closing_expected"),
    difference: integer("difference"),
    note: text("note"),
    createdAt: createdAt(),
    ...editStamps(),
  },
  (t) => ({
    deviceOpenIdx: index("shifts_business_device_idx").on(t.businessId, t.deviceCode, t.closedAt),
  }),
);

export type Shift = typeof shifts.$inferSelect;
