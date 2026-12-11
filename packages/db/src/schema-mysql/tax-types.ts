// GENERATED from src/schema/tax-types.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint, boolean } from "drizzle-orm/mysql-core";
import { TAX_KINDS } from "@business-suite/types";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";

/**
 * The shop's sales tax types (plans/research/sales-tax.md), picked per item. Bill lines copy the
 * rate and kind they used, so editing a type never changes an old bill. Archived, never deleted.
 */
export const taxTypes = mysqlTable("tax_types", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  name: varchar("name", { length: 255 }).notNull(),
  /** Hundredths of a percent: 1800 = 18%. */
  rate: bigint("rate", { mode: "number" }).notNull(),
  kind: varchar("kind", { length: 32, enum: TAX_KINDS }).notNull(),
  /** Items without their own tax type use this one; exactly one per shop. */
  isDefault: boolean("is_default").notNull().default(false),
  archivedAt: bigint("archived_at", { mode: "number" }),
  createdAt: createdAt(),
  ...editStamps(),
});

export type TaxType = typeof taxTypes.$inferSelect;
export type NewTaxType = typeof taxTypes.$inferInsert;
