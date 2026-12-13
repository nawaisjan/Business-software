// GENERATED from src/schema/sale-returns.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint, boolean, uniqueIndex, index } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";
import { warehouses } from "./warehouses";
import { parties } from "./parties";
import { accounts } from "./accounts";
import { users } from "./users";
import { items } from "./items";
import { sales, saleItems } from "./sales";
import { REFUND_METHODS } from "@business-suite/types";

/**
 * A sale return (credit note): goods back from a customer and the money given back, either
 * as cash from an account or as credit on their khata. Linked to the original sale when
 * there is one; `saleId` is null for a return without the bill. Posted once, never edited
 * (its effects are ledger rows with refType "sale_return"). See plans/research/sale-returns.md.
 */
export const saleReturns = mysqlTable(
  "sale_returns",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    branchId: foreignId("branch_id").references(() => branches.id),
    warehouseId: foreignId("warehouse_id")
      .notNull()
      .references(() => warehouses.id),
    returnNumber: varchar("return_number", { length: 255 }).notNull(),
    saleId: foreignId("sale_id").references(() => sales.id),
    partyId: foreignId("party_id").references(() => parties.id),
    date: bigint("date", { mode: "number" }).notNull(),
    /** Paisa refunded in total (cash or khata). */
    total: bigint("total", { mode: "number" }).notNull(),
    /** Paisa of sales tax given back (inside total): the tax the returned lines had charged. */
    tax: bigint("tax", { mode: "number" }).notNull().default(0),
    /** Paisa of further tax given back (inside total). */
    furtherTax: bigint("further_tax", { mode: "number" }).notNull().default(0),
    /** Paisa of advance income tax (s.236H) given back (inside total): the sale's, in proportion. */
    advanceTax: bigint("advance_tax", { mode: "number" }).notNull().default(0),
    refundMethod: varchar("refund_method", { length: 32, enum: REFUND_METHODS }).notNull(),
    /** Where cash came from (refundMethod "cash"). */
    accountId: foreignId("account_id").references(() => accounts.id),
    reason: varchar("reason", { length: 255 }),
    /** refundMethod "exchange": the sale the credit was used on (set once; cleared if that sale is voided). */
    exchangeSaleId: foreignId("exchange_sale_id").references(() => sales.id),
    /** Set once when deleted (plans/research/bills.md "Deleted bills"); every effect is reversed, who and why are in `deletions`. */
    voidedAt: bigint("voided_at", { mode: "number" }),
    createdBy: foreignId("created_by").references(() => users.id),
    createdAt: createdAt(),
    ...editStamps(),
  },
  (t) => ({
    uniqueNumber: uniqueIndex("sale_returns_business_number_idx").on(t.businessId, t.returnNumber),
    exchangeSaleIdx: index("sale_returns_exchange_sale_idx").on(t.exchangeSaleId),
    saleIdx: index("sale_returns_sale_idx").on(t.saleId),
  }),
);

export const saleReturnItems = mysqlTable(
  "sale_return_items",
  {
    id: id(),
    returnId: foreignId("return_id")
      .notNull()
      .references(() => saleReturns.id),
    /** The sale line this comes back from (null without a bill). */
    saleItemId: foreignId("sale_item_id").references(() => saleItems.id),
    itemId: foreignId("item_id")
      .notNull()
      .references(() => items.id),
    /** Place on the bill (0, 1, 2…): lines always show in the order they were entered, on any database. */
    position: bigint("position", { mode: "number" }).notNull().default(0),
    qty: bigint("qty", { mode: "number" }).notNull(),
    /** The pack the line was entered in (plans/research/items-and-stock.md); qty stays in base units. NULL = the base unit. */
    unitName: varchar("unit_name", { length: 255 }),
    unitFactor: bigint("unit_factor", { mode: "number" }).notNull().default(1),
    /** Paisa refunded for this line (its share of the bill, or the agreed price without a bill). */
    refund: bigint("refund", { mode: "number" }).notNull(),
    /** Paisa of sales tax inside this refund (its share of the sale line's tax). */
    tax: bigint("tax", { mode: "number" }).notNull().default(0),
    /** Paisa of further tax inside this refund (its share of the sale line's). */
    furtherTax: bigint("further_tax", { mode: "number" }).notNull().default(0),
    /** 1 = back on the shelf; 0 = damaged/not resellable (stock doesn't come back). */
    restock: boolean("restock").notNull(),
    /** Paisa of the sale line's cost these units carried (restocked: put back into stock value;
     * damaged: stays a loss). Null when the cost was unknown (sold before costing). */
    costTotal: bigint("cost_total", { mode: "number" }),
  },
  (t) => ({
    returnIdx: index("sale_return_items_return_idx").on(t.returnId),
    saleItemIdx: index("sale_return_items_sale_item_idx").on(t.saleItemId),
  }),
);

export type SaleReturn = typeof saleReturns.$inferSelect;
export type SaleReturnItem = typeof saleReturnItems.$inferSelect;
