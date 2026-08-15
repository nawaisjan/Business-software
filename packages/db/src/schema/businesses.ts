import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { id, createdAt } from "./_helpers";
import { BUSINESS_TYPES, LANGUAGES, VIEW_MODES, PRINTER_TYPES } from "@business-suite/types";

/**
 * A business is a fully isolated setup — its own parties, items, sales, everything.
 * Businesses never share data with one another, even under the same install
 * (a customer running crockery + perfume + pharmacy sets up three of these,
 * with zero cross-visibility — see project decision log, not a "switch company" feature).
 */
export const businesses = sqliteTable("businesses", {
  id: id(),
  name: text("name").notNull(),
  businessType: text("business_type", { enum: BUSINESS_TYPES }).notNull(),
  language: text("language", { enum: LANGUAGES }).notNull().default("en"),
  currency: text("currency").notNull().default("PKR"),
  viewMode: text("view_mode", { enum: VIEW_MODES }).notNull().default("simple"),
  printerPreference: text("printer_preference", { enum: PRINTER_TYPES }).notNull().default("a4"),
  createdAt: createdAt(),
});

export type Business = typeof businesses.$inferSelect;
export type NewBusiness = typeof businesses.$inferInsert;
