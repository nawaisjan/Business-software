import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";

export const units = sqliteTable("units", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  name: text("name").notNull(),
  /** FBR's name for this unit ("Numbers, pieces, units", "KG"); null = FBR's "Numbers, pieces, units". */
  fbrUom: text("fbr_uom"),
  /**
   * How many decimals a quantity in this unit may have: 0 = whole numbers only (Piece), up to 3 (1.250 Kg).
   * plans/research/selling-in-parts.md.
   */
  decimals: integer("decimals").notNull().default(0),
  archivedAt: integer("archived_at"),
  createdAt: createdAt(),
  ...editStamps(),
});

export type Unit = typeof units.$inferSelect;
export type NewUnit = typeof units.$inferInsert;
