// GENERATED from src/schema/shifts.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint, index } from "drizzle-orm/mysql-core";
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
export const shifts = mysqlTable(
  "shifts",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    /** Till this shift belongs to (one open shift per device). */
    deviceCode: varchar("device_code", { length: 255 }).notNull(),
    /** The cash drawer's account. */
    cashAccountId: foreignId("cash_account_id")
      .notNull()
      .references(() => accounts.id),
    openedBy: foreignId("opened_by").references(() => users.id),
    openedByName: varchar("opened_by_name", { length: 255 }),
    openedAt: bigint("opened_at", { mode: "number" }).notNull(),
    /** Paisa counted at open, and what the books said then. */
    openingCounted: bigint("opening_counted", { mode: "number" }).notNull(),
    openingExpected: bigint("opening_expected", { mode: "number" }).notNull(),
    closedBy: foreignId("closed_by").references(() => users.id),
    closedByName: varchar("closed_by_name", { length: 255 }),
    closedAt: bigint("closed_at", { mode: "number" }),
    /** Paisa: counted at close, expected at close, counted − expected (negative = short). */
    closingCounted: bigint("closing_counted", { mode: "number" }),
    closingExpected: bigint("closing_expected", { mode: "number" }),
    difference: bigint("difference", { mode: "number" }),
    note: varchar("note", { length: 255 }),
    createdAt: createdAt(),
    ...editStamps(),
  },
  (t) => ({
    deviceOpenIdx: index("shifts_business_device_idx").on(t.businessId, t.deviceCode, t.closedAt),
  }),
);

export type Shift = typeof shifts.$inferSelect;
