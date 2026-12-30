import { sqliteTable, text, blob, integer } from "drizzle-orm/sqlite-core";
import { id, createdAt, editStamps } from "./_helpers";
import {
  BUSINESS_TYPES,
  LANGUAGES,
  VIEW_MODES,
  PRINTER_TYPES,
  BILL_LANGUAGES,
  PROVINCES,
  FBR_MODES,
} from "@business-suite/types";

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
  /** What a shop of type "other" said it sells (sign-up's "Other shop" box); tells us which types to add next. */
  businessTypeOther: text("business_type_other"),
  language: text("language", { enum: LANGUAGES }).notNull().default("en"),
  currency: text("currency").notNull().default("PKR"),
  viewMode: text("view_mode", { enum: VIEW_MODES }).notNull().default("simple"),
  printerPreference: text("printer_preference", { enum: PRINTER_TYPES }).notNull().default("a4"),
  // Optional shop details, printed on invoices and receipts.
  phone: text("phone"),
  address: text("address"),
  /** National Tax Number (FBR). */
  ntn: text("ntn"),
  /** Small JPEG/PNG, resized client-side; a BLOB so whole-file backups cover it (like item images). */
  logo: blob("logo", { mode: "buffer" }),
  /** Payment terms for customers without their own credit days; drives "overdue". */
  defaultCreditDays: integer("default_credit_days").notNull().default(30),
  /** How customers can pay (Raast ID, IBAN, wallet numbers); printed on statements, added to reminders. */
  paymentDetails: text("payment_details"),
  /** The shop's static Raast/wallet QR picture, printed on statements (same handling as the logo). */
  paymentQr: blob("payment_qr", { mode: "buffer" }),
  // Bill design (plans/research/bills.md): the same on every till; paper width stays per computer.
  /** One short line under the shop name, e.g. "Wholesale & Retail". */
  billHeader: text("bill_header"),
  /** Terms and closing lines at the bottom of every bill ("Goods once sold…"). */
  billFooter: text("bill_footer"),
  /** Bills can print in another language than the screens (cashier in English, bills in Urdu). */
  billLanguage: text("bill_language", { enum: BILL_LANGUAGES }).notNull().default("en"),
  billShowLogo: integer("bill_show_logo", { mode: "boolean" }).notNull().default(true),
  /** Khata customers' previous balance and balance after the bill. */
  billShowBalance: integer("bill_show_balance", { mode: "boolean" }).notNull().default(true),
  /** "You saved Rs X" under the total when the bill had a discount. */
  billShowSaved: integer("bill_show_saved", { mode: "boolean" }).notNull().default(true),
  /** The total in words on A4 bills ("Rupees Two Thousand Only"); English and Roman Urdu bills. */
  billAmountInWords: integer("bill_amount_in_words", { mode: "boolean" }).notNull().default(true),
  /** "Received by" and "Delivered by" signature lines at the bottom of A4 bills. */
  billSignatureLines: integer("bill_signature_lines", { mode: "boolean" }).notNull().default(false),
  /** Owner's view while billing: the bill's profit under its total (never printed; only for people who can see costs). Off by default. */
  showSaleProfit: integer("show_sale_profit", { mode: "boolean" }).notNull().default(false),
  /**
   * Owner's view while billing: an ⓘ on each line that shows its purchase price (and the line's
   * profit) on hover or tap, on the Sale invoice and/or POS. Never printed; only for people who can
   * see costs. Off by default.
   */
  costHintOnSale: integer("cost_hint_on_sale", { mode: "boolean" }).notNull().default(false),
  costHintOnPos: integer("cost_hint_on_pos", { mode: "boolean" }).notNull().default(false),
  // Extra fields in the item table while entering a sale or purchase (the table's ⊕ menu). Off by default.
  billLineCode: integer("bill_line_code", { mode: "boolean" }).notNull().default(false),
  billLineCategory: integer("bill_line_category", { mode: "boolean" }).notNull().default(false),
  billLineDescription: integer("bill_line_description", { mode: "boolean" }).notNull().default(false),
  billLineDiscount: integer("bill_line_discount", { mode: "boolean" }).notNull().default(false),
  /** Refuse a sale that would take an item's stock below zero in that warehouse. Off by default (selling into minus is allowed). */
  stopSaleBelowZero: integer("stop_sale_below_zero", { mode: "boolean" }).notNull().default(false),
  /** Items marked "Has batch" keep stock by batch and expiry (pharmacies; plans/research/batches-and-expiry.md). Off by default. */
  trackBatches: integer("track_batches", { mode: "boolean" }).notNull().default(false),
  /** Medicines carry a formula (salts and strengths): search by salt, "same formula" brands (plans/research/shop-types.md). */
  trackFormula: integer("track_formula", { mode: "boolean" }).notNull().default(false),
  // Sales tax (plans/research/sales-tax.md). Off: nothing about tax shows anywhere.
  salesTaxEnabled: integer("sales_tax_enabled", { mode: "boolean" }).notNull().default(false),
  /** On: shelf prices already include the tax (as printed on packs); off: tax is added on top. */
  pricesIncludeTax: integer("prices_include_tax", { mode: "boolean" }).notNull().default(true),
  /** Month the financial year starts (1-12); Pakistan's is July to June. */
  financialYearStartMonth: integer("financial_year_start_month").notNull().default(7),
  /** The date the starting balances (cash, khata, loans) are "as of"; null until the owner sets them. */
  startingBalancesDate: integer("starting_balances_date"),
  /** Sales tax registration number (FBR), printed with the NTN. */
  strn: text("strn"),
  /** Where the business is (FBR's province list); printed on tax invoices and sent to FBR. Null = not given. */
  province: text("province", { enum: PROVINCES }),
  /**
   * Further tax (s.3(1A), hundredths of a percent; 0 = off): added on taxed goods sold to a customer
   * without an STRN. Walk-in bills are left out (plans/research/fbr-integration.md).
   */
  furtherTaxRate: integer("further_tax_rate").notNull().default(0),
  /**
   * Advance income tax (s.236H, hundredths of a percent; 0 = off): added to the bills of customers
   * switched on for it (retailers), on the goods total with tax. Income tax: works with sales tax off.
   */
  advanceTaxRate: integer("advance_tax_rate").notNull().default(0),
  /** FBR Digital Invoicing: off, sandbox (testing) or live (every sales tax bill is sent to FBR). */
  fbrMode: text("fbr_mode", { enum: FBR_MODES }).notNull().default("off"),
  // The books (plans/research/accounting.md, step 7).
  /** On: the accountant's screens (trial balance, ledger, journal, manual entries). Off by default. */
  accountantTools: integer("accountant_tools", { mode: "boolean" }).notNull().default(false),
  /** Month lock: the last moment of the last closed day (Unix ms); nothing dated up to it can be added. */
  booksClosedThrough: integer("books_closed_through"),
  /** When the books were closed, to spot entries added later (a till that was offline). */
  booksClosedAt: integer("books_closed_at"),
  /** Notification types the owner switched off, comma-separated (plans/research/notifications.md); "" = all on. */
  alertsOff: text("alerts_off").notNull().default(""),
  createdAt: createdAt(),
  ...editStamps(),
});

export type Business = typeof businesses.$inferSelect;
export type NewBusiness = typeof businesses.$inferInsert;
