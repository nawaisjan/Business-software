import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { TAX_KINDS } from "@business-suite/types";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";

/**
 * The shop's sales tax types (plans/research/sales-tax.md), picked per item. Bill lines copy the
 * rate and kind they used, so editing a type never changes an old bill. Archived, never deleted.
 */
export const taxTypes = sqliteTable("tax_types", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  name: text("name").notNull(),
  /** Hundredths of a percent: 1800 = 18%. */
  rate: integer("rate").notNull(),
  kind: text("kind", { enum: TAX_KINDS }).notNull(),
  /** Items without their own tax type use this one; exactly one per shop. */
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
  /**
   * How FBR names this tax (its sale type, e.g. "Goods at Reduced Rate") and the schedule and serial
   * it comes under, for reduced, exempt and zero-rated goods. Null = worked out from the kind.
   */
  fbrSaleType: text("fbr_sale_type"),
  fbrSroScheduleNo: text("fbr_sro_schedule_no"),
  fbrSroItemSerialNo: text("fbr_sro_item_serial_no"),
  archivedAt: integer("archived_at"),
  createdAt: createdAt(),
  ...editStamps(),
});

export type TaxType = typeof taxTypes.$inferSelect;
export type NewTaxType = typeof taxTypes.$inferInsert;
