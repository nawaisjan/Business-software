// GENERATED from src/schema/purchase-returns.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint, uniqueIndex, index } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";
import { warehouses } from "./warehouses";
import { parties } from "./parties";
import { accounts } from "./accounts";
import { users } from "./users";
import { items } from "./items";
import { purchases, purchaseItems } from "./purchases";
import { REFUND_METHODS } from "@business-suite/types";

/**
 * A purchase return (debit note): goods sent back to a supplier, with the money coming back
 * as cash or as less owed on their khata. Linked to the original purchase when there is one.
 * Posted once, never edited (effects are ledger rows with refType "purchase_return").
 * See plans/research/purchase-returns.md.
 */
export const purchaseReturns = mysqlTable(
  "purchase_returns",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    branchId: foreignId("branch_id").references(() => branches.id),
    /** Goods leave this warehouse. */
    warehouseId: foreignId("warehouse_id")
      .notNull()
      .references(() => warehouses.id),
    returnNumber: varchar("return_number", { length: 255 }).notNull(),
    purchaseId: foreignId("purchase_id").references(() => purchases.id),
    partyId: foreignId("party_id").references(() => parties.id),
    date: bigint("date", { mode: "number" }).notNull(),
    /** Paisa coming back from the supplier (cash or khata). */
    total: bigint("total", { mode: "number" }).notNull(),
    /** Paisa of input tax reversed (inside total): no longer claimable once the goods go back. */
    tax: bigint("tax", { mode: "number" }).notNull().default(0),
    refundMethod: varchar("refund_method", { length: 32, enum: REFUND_METHODS }).notNull(),
    /** Where returned cash goes (refundMethod "cash"). */
    accountId: foreignId("account_id").references(() => accounts.id),
    reason: varchar("reason", { length: 255 }),
    /** Set once when deleted (plans/research/bills.md "Deleted bills"); every effect is reversed, who and why are in `deletions`. */
    voidedAt: bigint("voided_at", { mode: "number" }),
    createdBy: foreignId("created_by").references(() => users.id),
    createdAt: createdAt(),
    ...editStamps(),
  },
  (t) => ({
    uniqueNumber: uniqueIndex("purchase_returns_business_number_idx").on(t.businessId, t.returnNumber),
    purchaseIdx: index("purchase_returns_purchase_idx").on(t.purchaseId),
  }),
);

export const purchaseReturnItems = mysqlTable(
  "purchase_return_items",
  {
    id: id(),
    returnId: foreignId("return_id")
      .notNull()
      .references(() => purchaseReturns.id),
    /** The purchase line these units came in on (null without the bill). */
    purchaseItemId: foreignId("purchase_item_id").references(() => purchaseItems.id),
    itemId: foreignId("item_id")
      .notNull()
      .references(() => items.id),
    /** Place on the bill (0, 1, 2…): lines always show in the order they were entered, on any database. */
    position: bigint("position", { mode: "number" }).notNull().default(0),
    qty: bigint("qty", { mode: "number" }).notNull(),
    /** The pack the line was entered in (plans/research/items-and-stock.md); qty stays in base units. NULL = the base unit. */
    unitName: varchar("unit_name", { length: 255 }),
    unitFactor: bigint("unit_factor", { mode: "number" }).notNull().default(1),
    /** Paisa coming back for this line, tax included. Stock value that leaves: amount − tax. */
    amount: bigint("amount", { mode: "number" }).notNull(),
    /** Paisa of input tax inside amount (its share of the purchase line's tax). */
    tax: bigint("tax", { mode: "number" }).notNull().default(0),
  },
  (t) => ({
    returnIdx: index("purchase_return_items_return_idx").on(t.returnId),
    purchaseItemIdx: index("purchase_return_items_purchase_item_idx").on(t.purchaseItemId),
  }),
);

export type PurchaseReturn = typeof purchaseReturns.$inferSelect;
