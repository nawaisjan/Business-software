// GENERATED from src/schema/purchases.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, bigint, boolean } from "drizzle-orm/mysql-core";
import { id, createdAt, foreignId, editStamps } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";
import { warehouses } from "./warehouses";
import { parties } from "./parties";
import { items } from "./items";
import { itemBatches } from "./item-batches";
import { users } from "./users";
import { PAYMENT_STATUSES, TAX_KINDS } from "@business-suite/types";

export const purchases = mysqlTable("purchases", {
  id: id(),
  businessId: foreignId("business_id")
    .notNull()
    .references(() => businesses.id),
  branchId: foreignId("branch_id").references(() => branches.id),
  warehouseId: foreignId("warehouse_id").references(() => warehouses.id),
  billNumber: varchar("bill_number", { length: 255 }),
  partyId: foreignId("party_id").references(() => parties.id),
  date: bigint("date", { mode: "number" }).notNull(),
  total: bigint("total", { mode: "number" }).notNull(),
  /** Input tax on the bill (sum of the lines' tax): sales tax paid to the supplier that the shop can claim back. */
  tax: bigint("tax", { mode: "number" }).notNull().default(0),
  /** Discount on the whole bill (paisa); shared across the lines, so the stock goes in at what was really paid. */
  discount: bigint("discount", { mode: "number" }).notNull().default(0),
  notes: varchar("notes", { length: 255 }),
  /** Extra charges on the supplier's bill (cartage, freight, loading), not taxed; owed with the bill and added to the stock's cost. */
  charges: bigint("charges", { mode: "number" }).notNull().default(0),
  /** What the extra charges were for ("Cartage"); null without charges. */
  chargesLabel: varchar("charges_label", { length: 255 }),
  /** How the supplier's prices were entered: true = including tax, false = tax added on top, null = no sales tax. */
  pricesIncludeTax: boolean("prices_include_tax"),
  paymentStatus: varchar("payment_status", { length: 32, enum: PAYMENT_STATUSES }).notNull().default("unpaid"),
  /** Who entered it (shown in the bill's history); null on purchases from before 2026-12-09. */
  createdBy: foreignId("created_by").references(() => users.id),
  /** Set once when deleted (plans/research/bills.md "Deleted bills"); every effect is reversed, who and why are in `deletions`. */
  voidedAt: bigint("voided_at", { mode: "number" }),
  createdAt: createdAt(),
  ...editStamps(),
});

export const purchaseItems = mysqlTable("purchase_items", {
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
  description: varchar("description", { length: 255 }),
  /** Place on the bill (0, 1, 2…): lines always show in the order they were entered, on any database. */
  position: bigint("position", { mode: "number" }).notNull().default(0),
  qty: bigint("qty", { mode: "number" }).notNull(),
  /** The pack the line was entered in (plans/research/items-and-stock.md); qty stays in base units. Factor 1 = the item's own unit (NULL: it had none, or an older bill). */
  unitName: varchar("unit_name", { length: 255 }),
  unitFactor: bigint("unit_factor", { mode: "number" }).notNull().default(1),
  unitCost: bigint("unit_cost", { mode: "number" }).notNull(),
  /** qty × cost, less the line's own discount. */
  lineTotal: bigint("line_total", { mode: "number" }).notNull(),
  /** The supplier's discount on this item alone (paisa), already off lineTotal. */
  itemDiscount: bigint("item_discount", { mode: "number" }).notNull().default(0),
  // Per-line tax (plans/research/sales-tax.md), copied when saved; lines from before: no tax, amount null.
  /** The tax type's rate (hundredths of a percent) and kind on the day; null = no sales tax. */
  taxRate: bigint("tax_rate", { mode: "number" }),
  taxKind: varchar("tax_kind", { length: 32, enum: TAX_KINDS }),
  /** Input tax on this line (paisa); the stock goes in at amount − tax. */
  tax: bigint("tax", { mode: "number" }).notNull().default(0),
  /** What the shop pays the supplier for this line, with its tax (paisa). */
  amount: bigint("amount", { mode: "number" }),
});

export type Purchase = typeof purchases.$inferSelect;
export type NewPurchase = typeof purchases.$inferInsert;
export type PurchaseItem = typeof purchaseItems.$inferSelect;
export type NewPurchaseItem = typeof purchaseItems.$inferInsert;
