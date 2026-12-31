import { sqliteTable, text, integer, uniqueIndex, index } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId, editStamps, quantity } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";
import { parties } from "./parties";
import { items } from "./items";
import { users } from "./users";
import { DELETE_REASONS, FBR_STATUSES, PAYMENT_STATUSES, PAYMENT_MODES, SALE_CHANNELS, TAX_KINDS } from "@business-suite/types";

export const sales = sqliteTable(
  "sales",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    branchId: foreignId("branch_id").references(() => branches.id),
    invoiceNumber: text("invoice_number").notNull(),
    partyId: foreignId("party_id").references(() => parties.id),
    date: integer("date").notNull(),
    subtotal: integer("subtotal").notNull(),
    discount: integer("discount").notNull().default(0),
    /** Sales tax on the bill (sum of the lines' tax). Bills from before per-line tax: a bill-level tax added on top. */
    tax: integer("tax").notNull().default(0),
    /** Extra charges on top of the goods (delivery, packing), not taxed; part of the total. */
    charges: integer("charges").notNull().default(0),
    /** What the extra charges were for ("Delivery"); null without charges. */
    chargesLabel: text("charges_label"),
    /** Further tax on the bill (sum of the lines'); part of the total, booked with the sales tax. */
    furtherTax: integer("further_tax").notNull().default(0),
    /** Advance income tax (s.236H) added to this bill; part of the total, owed to FBR. */
    advanceTax: integer("advance_tax").notNull().default(0),
    /** When an unpaid khata bill should be paid by (start of that day); null = paid at the counter or a walk-in. */
    dueDate: integer("due_date"),
    total: integer("total").notNull(),
    /** How this bill charged sales tax: true = inside the prices, false = added on top, null = no sales tax. */
    pricesIncludeTax: integer("prices_include_tax", { mode: "boolean" }),
    paymentStatus: text("payment_status", { enum: PAYMENT_STATUSES }).notNull().default("unpaid"),
    paymentMode: text("payment_mode", { enum: PAYMENT_MODES }),
    channel: text("channel", { enum: SALE_CHANNELS }).notNull().default("invoice"),
    /** FBR's number for this bill, once sent (printed with the QR code). */
    fbrInvoiceNo: text("fbr_invoice_no"),
    fbrQrData: text("fbr_qr_data"),
    /** Its FBR state (null = not for FBR); see FBR_STATUSES. Set by the till when saved, then by the server's sender. */
    fbrStatus: text("fbr_status", { enum: FBR_STATUSES }),
    /** FBR's reason when it refused the bill, or why it couldn't be sent. */
    fbrError: text("fbr_error"),
    /** When FBR accepted it. */
    fbrSentAt: integer("fbr_sent_at"),
    createdBy: foreignId("created_by").references(() => users.id),
    /** Set once, never cleared — a voided sale stays in the ledger forever (append-only),
     * this just marks it as reversed. See invoice/void-sale.ts. */
    voidedAt: integer("voided_at"),
    /** Who deleted (voided) it, why and a note (plans/research/bills.md "Deleted bills"). An edit's
     * old bill has who but no reason: the new bill's replacesSaleId says why. */
    voidedBy: foreignId("voided_by").references(() => users.id),
    voidReason: text("void_reason", { enum: DELETE_REASONS }),
    voidNote: text("void_note"),
    /** An edit's new bill points at the bill it replaced (voided in the same save); null otherwise. */
    replacesSaleId: text("replaces_sale_id"),
    /** "Bring back": the deleted bill this one was made again from; null otherwise. */
    remadeFromSaleId: text("remade_from_sale_id"),
    createdAt: createdAt(),
    ...editStamps(),
  },
  (t) => ({
    // A sale number is never reused within a business (voided sales keep theirs).
    uniqueInvoiceNumber: uniqueIndex("sales_business_invoice_number_idx").on(t.businessId, t.invoiceNumber),
  }),
);

export const saleItems = sqliteTable(
  "sale_items",
  {
    id: id(),
    saleId: foreignId("sale_id")
      .notNull()
      .references(() => sales.id),
    itemId: foreignId("item_id")
      .notNull()
      .references(() => items.id),
    /** A custom line's own name ("Plastic bag"): sold as the shop's "Other item"; null = the item's name. */
    lineName: text("line_name"),
    /** A note on this line ("Red, 1 year warranty"), printed under the item's name. */
    description: text("description"),
    /** Place on the bill (0, 1, 2…): lines always show in the order they were entered, on any database. */
    position: integer("position").notNull().default(0),
    qty: quantity("qty").notNull(),
    /** The pack the line was entered in (plans/research/items-and-stock.md); qty stays in base units. Factor 1 = the item's own unit (NULL: it had none, or an older bill). */
    unitName: text("unit_name"),
    unitFactor: quantity("unit_factor").notNull().default(1),
    unitPrice: integer("unit_price").notNull(),
    /** qty × price, less the line's own discount. */
    lineTotal: integer("line_total").notNull(),
    /** The discount given on this item alone (paisa), already off lineTotal; the bill discount's share is `discount`. */
    itemDiscount: integer("item_discount").notNull().default(0),
    /** Weighted average cost per unit at the moment of sale (paisa, rounded). NULL = cost
     * unknown (item never purchased and no purchase price) or a sale from before costing. */
    unitCost: integer("unit_cost"),
    /** Exact cost of the whole line (paisa) — profit uses this, not qty × unitCost. NULL as above. */
    costTotal: integer("cost_total"),
    // Per-line amounts (plans/research/sales-tax.md), copied when saved so a later change to
    // the item or its tax type never changes this bill. Lines from before: discount 0, amount null.
    /** This line's share of the bill discount (paisa). */
    discount: integer("discount").notNull().default(0),
    /** The tax type's rate (hundredths of a percent) and kind on the day; null = no sales tax. */
    taxRate: integer("tax_rate"),
    taxKind: text("tax_kind", { enum: TAX_KINDS }),
    /** Sales tax the shop charged on this line (paisa). */
    tax: integer("tax").notNull().default(0),
    /** Further tax on this line (paisa): a customer without an STRN; inside amount. */
    furtherTax: integer("further_tax").notNull().default(0),
    /** What the customer paid for this line: after its discount share, with its tax and further tax (paisa). */
    amount: integer("amount"),
  },
  (t) => ({
    saleIdx: index("sale_items_sale_idx").on(t.saleId),
    itemIdx: index("sale_items_item_idx").on(t.itemId),
  }),
);

export type Sale = typeof sales.$inferSelect;
export type NewSale = typeof sales.$inferInsert;
export type SaleItem = typeof saleItems.$inferSelect;
export type NewSaleItem = typeof saleItems.$inferInsert;
