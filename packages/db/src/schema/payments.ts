import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";
import { parties } from "./parties";
import { sales } from "./sales";
import { purchases } from "./purchases";
import { PAYMENT_DIRECTIONS, PAYMENT_MODES } from "@business-suite/types";

export const payments = sqliteTable("payments", {
  id: id(),
  businessId: foreignId("business_id").notNull().references(() => businesses.id),
  partyId: foreignId("party_id").references(() => parties.id),
  direction: text("direction", { enum: PAYMENT_DIRECTIONS }).notNull(),
  amount: integer("amount").notNull(),
  mode: text("mode", { enum: PAYMENT_MODES }).notNull(),
  linkedSaleId: foreignId("linked_sale_id").references(() => sales.id),
  linkedPurchaseId: foreignId("linked_purchase_id").references(() => purchases.id),
  date: integer("date").notNull(),
  createdAt: createdAt(),
});

export type Payment = typeof payments.$inferSelect;
export type NewPayment = typeof payments.$inferInsert;
