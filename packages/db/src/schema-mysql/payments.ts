// GENERATED from src/schema/payments.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";
import { parties } from "./parties";
import { sales } from "./sales";
import { purchases } from "./purchases";
import { PAYMENT_DIRECTIONS, PAYMENT_MODES } from "@business-suite/types";

export const payments = mysqlTable("payments", {
  id: id(),
  businessId: foreignId("business_id").notNull().references(() => businesses.id),
  partyId: foreignId("party_id").references(() => parties.id),
  direction: varchar("direction", { length: 32, enum: PAYMENT_DIRECTIONS }).notNull(),
  amount: bigint("amount", { mode: "number" }).notNull(),
  mode: varchar("mode", { length: 32, enum: PAYMENT_MODES }).notNull(),
  linkedSaleId: foreignId("linked_sale_id").references(() => sales.id),
  linkedPurchaseId: foreignId("linked_purchase_id").references(() => purchases.id),
  date: bigint("date", { mode: "number" }).notNull(),
  createdAt: createdAt(),
});

export type Payment = typeof payments.$inferSelect;
export type NewPayment = typeof payments.$inferInsert;
