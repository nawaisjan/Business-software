import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";
import { parties } from "./parties";
import { items } from "./items";
import { users } from "./users";
import { PAYMENT_STATUSES, PAYMENT_MODES, SYNC_STATUSES, SALE_CHANNELS } from "@business-suite/types";

export const sales = sqliteTable("sales", {
  id: id(),
  businessId: foreignId("business_id").notNull().references(() => businesses.id),
  branchId: foreignId("branch_id").references(() => branches.id),
  invoiceNumber: text("invoice_number").notNull(),
  partyId: foreignId("party_id").references(() => parties.id),
  date: integer("date").notNull(),
  subtotal: integer("subtotal").notNull(),
  discount: integer("discount").notNull().default(0),
  tax: integer("tax").notNull().default(0),
  total: integer("total").notNull(),
  paymentStatus: text("payment_status", { enum: PAYMENT_STATUSES }).notNull().default("unpaid"),
  paymentMode: text("payment_mode", { enum: PAYMENT_MODES }),
  channel: text("channel", { enum: SALE_CHANNELS }).notNull().default("invoice"),
  fbrInvoiceNo: text("fbr_invoice_no"),
  fbrQrData: text("fbr_qr_data"),
  createdBy: foreignId("created_by").references(() => users.id),
  syncStatus: text("sync_status", { enum: SYNC_STATUSES }).notNull().default("pending"),
  /** Set once, never cleared — a voided sale stays in the ledger forever (append-only),
   * this just marks it as reversed. See invoice/void-sale.ts. */
  voidedAt: integer("voided_at"),
  createdAt: createdAt(),
});

export const saleItems = sqliteTable("sale_items", {
  id: id(),
  saleId: foreignId("sale_id").notNull().references(() => sales.id),
  itemId: foreignId("item_id").notNull().references(() => items.id),
  qty: integer("qty").notNull(),
  unitPrice: integer("unit_price").notNull(),
  lineTotal: integer("line_total").notNull(),
});

export type Sale = typeof sales.$inferSelect;
export type NewSale = typeof sales.$inferInsert;
export type SaleItem = typeof saleItems.$inferSelect;
export type NewSaleItem = typeof saleItems.$inferInsert;
