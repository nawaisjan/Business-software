// GENERATED from src/schema/devices.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, uniqueIndex } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";

/**
 * The tills (and later phones and browsers) of a business. `code` ("A", "B", … "Z", "AA", …) is
 * unique per business and prefixes the device's document numbers, so offline tills never
 * produce the same number (plans/research/sync-ready-data.md). Which device an install is
 * lives in the desktop-only `this_device`.
 */
export const devices = mysqlTable(
  "devices",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    code: varchar("code", { length: 255 }).notNull(),
    name: varchar("name", { length: 255 }).notNull(),
    /** The branch this till sells for: its sales, stock and cash drawer (plans/research/branches.md). */
    branchId: foreignId("branch_id").references(() => branches.id),
    createdAt: createdAt(),
    ...editStamps(),
  },
  (t) => ({
    oneCodePerBusiness: uniqueIndex("devices_business_code_idx").on(t.businessId, t.code),
  }),
);

export type Device = typeof devices.$inferSelect;
