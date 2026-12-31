import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId, editStamps, quantity } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";
import { warehouses } from "./warehouses";
import { parties } from "./parties";
import { items } from "./items";
import { itemBatches } from "./item-batches";
import { users } from "./users";
import { PAYMENT_STATUSES, TAX_KINDS } from "@business-suite/types";

export const purchases = sqliteTable("purchases", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  branchId: foreignId("branch_id").references(() => branches.id),
  warehouseId: foreignId("warehouse_id").references(() => warehouses.id),
  billNumber: text("bill_number"),
  partyId: foreignId("party_id").references(() => parties.id),
  date: integer("date").notNull(),
  total: integer("total").notNull(),
  /** Input tax on the bill (sum of the lines' tax): sales tax paid to the supplier that the shop can claim back. */
  tax: integer("tax").notNull().default(0),
  /** Discount on the whole bill (paisa); shared across the lines, so the stock goes in at what was really paid. */
  discount: integer("discount").notNull().default(0),
  notes: text("notes"),
  /** Extra charges on the supplier's bill (cartage, freight, loading), not taxed; owed with the bill and added to the stock's cost. */
  charges: integer("charges").notNull().default(0),
  /** What the extra charges were for ("Cartage"); null without charges. */
  chargesLabel: text("charges_label"),
  /** How the supplier's prices were entered: true = including tax, false = tax added on top, null = no sales tax. */
  pricesIncludeTax: integer("prices_include_tax", { mode: "boolean" }),
  paymentStatus: text("payment_status", { enum: PAYMENT_STATUSES }).notNull().default("unpaid"),
  /** Who entered it (shown in the bill's history); null on purchases from before 2026-12-09. */
  createdBy: foreignId("created_by").references(() => users.id),
  /** Set once when deleted (plans/research/bills.md "Deleted bills"); every effect is reversed, who and why are in `deletions`. */
  voidedAt: integer("voided_at"),
  createdAt: createdAt(),
  ...editStamps(),
});

export const purchaseItems = sqliteTable("purchase_items", {
  id: id(),
  purchaseId: foreignId("purchase_id")
    .notNull()
    .references(() => purchases.id),
  itemId: foreignId("item_id")
    .notNull()
    .references(() => items.id),
  /** The batch bought (items with a batch, plans/research/batches-and-expiry.md); NULL: none. */
  batchId: foreignId("batch_id").references(() => itemBatches.id),
  /** A note on this line ("Red, batch 12"), shown under the item's name. */
  description: text("description"),
  /** Place on the bill (0, 1, 2…): lines always show in the order they were entered, on any database. */
  position: integer("position").notNull().default(0),
  qty: quantity("qty").notNull(),
  /** The pack the line was entered in (plans/research/items-and-stock.md); qty stays in base units. Factor 1 = the item's own unit (NULL: it had none, or an older bill). */
  unitName: text("unit_name"),
  unitFactor: quantity("unit_factor").notNull().default(1),
  unitCost: integer("unit_cost").notNull(),
  /** qty × cost, less the line's own discount. */
  lineTotal: integer("line_total").notNull(),
  /** The supplier's discount on this item alone (paisa), already off lineTotal. */
  itemDiscount: integer("item_discount").notNull().default(0),
  // Per-line tax (plans/research/sales-tax.md), copied when saved; lines from before: no tax, amount null.
  /** The tax type's rate (hundredths of a percent) and kind on the day; null = no sales tax. */
  taxRate: integer("tax_rate"),
  taxKind: text("tax_kind", { enum: TAX_KINDS }),
  /** Input tax on this line (paisa); the stock goes in at amount − tax. */
  tax: integer("tax").notNull().default(0),
  /** What the shop pays the supplier for this line, with its tax (paisa). */
  amount: integer("amount"),
});

export type Purchase = typeof purchases.$inferSelect;
export type NewPurchase = typeof purchases.$inferInsert;
export type PurchaseItem = typeof purchaseItems.$inferSelect;
export type NewPurchaseItem = typeof purchaseItems.$inferInsert;
