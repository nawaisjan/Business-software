// GENERATED from src/schema/units.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";

export const units = mysqlTable("units", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  name: varchar("name", { length: 255 }).notNull(),
  /** FBR's name for this unit ("Numbers, pieces, units", "KG"); null = FBR's "Numbers, pieces, units". */
  fbrUom: varchar("fbr_uom", { length: 255 }),
  /**
   * How many decimals a quantity in this unit may have: 0 = whole numbers only (Piece), up to 3 (1.250 Kg).
   * plans/research/selling-in-parts.md.
   */
  decimals: bigint("decimals", { mode: "number" }).notNull().default(0),
  archivedAt: bigint("archived_at", { mode: "number" }),
  createdAt: createdAt(),
  ...editStamps(),
});

export type Unit = typeof units.$inferSelect;
export type NewUnit = typeof units.$inferInsert;
