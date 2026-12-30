// GENERATED from src/schema/businesses.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, varchar, mediumtext, bigint, boolean } from "drizzle-orm/mysql-core";
import { id, createdAt, editStamps, longblob } from "./_helpers";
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
export const businesses = mysqlTable("businesses", {
  id: id(),
  name: varchar("name", { length: 255 }).notNull(),
  businessType: varchar("business_type", { length: 32, enum: BUSINESS_TYPES }).notNull(),
  /** What a shop of type "other" said it sells (sign-up's "Other shop" box); tells us which types to add next. */
  businessTypeOther: varchar("business_type_other", { length: 255 }),
  language: varchar("language", { length: 32, enum: LANGUAGES }).notNull().default("en"),
  currency: varchar("currency", { length: 255 }).notNull().default("PKR"),
  viewMode: varchar("view_mode", { length: 32, enum: VIEW_MODES }).notNull().default("simple"),
  printerPreference: varchar("printer_preference", { length: 32, enum: PRINTER_TYPES }).notNull().default("a4"),
  // Optional shop details, printed on invoices and receipts.
  phone: varchar("phone", { length: 255 }),
  address: varchar("address", { length: 255 }),
  /** National Tax Number (FBR). */
  ntn: varchar("ntn", { length: 255 }),
  /** Small JPEG/PNG, resized client-side; a BLOB so whole-file backups cover it (like item images). */
  logo: longblob("logo"),
  /** Payment terms for customers without their own credit days; drives "overdue". */
  defaultCreditDays: bigint("default_credit_days", { mode: "number" }).notNull().default(30),
  /** How customers can pay (Raast ID, IBAN, wallet numbers); printed on statements, added to reminders. */
  paymentDetails: varchar("payment_details", { length: 255 }),
  /** The shop's static Raast/wallet QR picture, printed on statements (same handling as the logo). */
  paymentQr: longblob("payment_qr"),
  // Bill design (plans/research/bills.md): the same on every till; paper width stays per computer.
  /** One short line under the shop name, e.g. "Wholesale & Retail". */
  billHeader: varchar("bill_header", { length: 255 }),
  /** Terms and closing lines at the bottom of every bill ("Goods once sold…"). */
  billFooter: mediumtext("bill_footer"),
  /** Bills can print in another language than the screens (cashier in English, bills in Urdu). */
  billLanguage: varchar("bill_language", { length: 32, enum: BILL_LANGUAGES }).notNull().default("en"),
  billShowLogo: boolean("bill_show_logo").notNull().default(true),
  /** Khata customers' previous balance and balance after the bill. */
  billShowBalance: boolean("bill_show_balance").notNull().default(true),
  /** "You saved Rs X" under the total when the bill had a discount. */
  billShowSaved: boolean("bill_show_saved").notNull().default(true),
  /** The total in words on A4 bills ("Rupees Two Thousand Only"); English and Roman Urdu bills. */
  billAmountInWords: boolean("bill_amount_in_words").notNull().default(true),
  /** "Received by" and "Delivered by" signature lines at the bottom of A4 bills. */
  billSignatureLines: boolean("bill_signature_lines").notNull().default(false),
  /** Owner's view while billing: the bill's profit under its total (never printed; only for people who can see costs). Off by default. */
  showSaleProfit: boolean("show_sale_profit").notNull().default(false),
  /**
   * Owner's view while billing: an ⓘ on each line that shows its purchase price (and the line's
   * profit) on hover or tap, on the Sale invoice and/or POS. Never printed; only for people who can
   * see costs. Off by default.
   */
  costHintOnSale: boolean("cost_hint_on_sale").notNull().default(false),
  costHintOnPos: boolean("cost_hint_on_pos").notNull().default(false),
  // Extra fields in the item table while entering a sale or purchase (the table's ⊕ menu). Off by default.
  billLineCode: boolean("bill_line_code").notNull().default(false),
  billLineCategory: boolean("bill_line_category").notNull().default(false),
  billLineDescription: boolean("bill_line_description").notNull().default(false),
  billLineDiscount: boolean("bill_line_discount").notNull().default(false),
  /** Refuse a sale that would take an item's stock below zero in that warehouse. Off by default (selling into minus is allowed). */
  stopSaleBelowZero: boolean("stop_sale_below_zero").notNull().default(false),
  /** Items marked "Has batch" keep stock by batch and expiry (pharmacies; plans/research/batches-and-expiry.md). Off by default. */
  trackBatches: boolean("track_batches").notNull().default(false),
  /** Medicines carry a formula (salts and strengths): search by salt, "same formula" brands (plans/research/shop-types.md). */
  trackFormula: boolean("track_formula").notNull().default(false),
  // Sales tax (plans/research/sales-tax.md). Off: nothing about tax shows anywhere.
  salesTaxEnabled: boolean("sales_tax_enabled").notNull().default(false),
  /** On: shelf prices already include the tax (as printed on packs); off: tax is added on top. */
  pricesIncludeTax: boolean("prices_include_tax").notNull().default(true),
  /** Month the financial year starts (1-12); Pakistan's is July to June. */
  financialYearStartMonth: bigint("financial_year_start_month", { mode: "number" }).notNull().default(7),
  /** The date the starting balances (cash, khata, loans) are "as of"; null until the owner sets them. */
  startingBalancesDate: bigint("starting_balances_date", { mode: "number" }),
  /** Sales tax registration number (FBR), printed with the NTN. */
  strn: varchar("strn", { length: 255 }),
  /** Where the business is (FBR's province list); printed on tax invoices and sent to FBR. Null = not given. */
  province: varchar("province", { length: 32, enum: PROVINCES }),
  /**
   * Further tax (s.3(1A), hundredths of a percent; 0 = off): added on taxed goods sold to a customer
   * without an STRN. Walk-in bills are left out (plans/research/fbr-integration.md).
   */
  furtherTaxRate: bigint("further_tax_rate", { mode: "number" }).notNull().default(0),
  /**
   * Advance income tax (s.236H, hundredths of a percent; 0 = off): added to the bills of customers
   * switched on for it (retailers), on the goods total with tax. Income tax: works with sales tax off.
   */
  advanceTaxRate: bigint("advance_tax_rate", { mode: "number" }).notNull().default(0),
  /** FBR Digital Invoicing: off, sandbox (testing) or live (every sales tax bill is sent to FBR). */
  fbrMode: varchar("fbr_mode", { length: 32, enum: FBR_MODES }).notNull().default("off"),
  // The books (plans/research/accounting.md, step 7).
  /** On: the accountant's screens (trial balance, ledger, journal, manual entries). Off by default. */
  accountantTools: boolean("accountant_tools").notNull().default(false),
  /** Month lock: the last moment of the last closed day (Unix ms); nothing dated up to it can be added. */
  booksClosedThrough: bigint("books_closed_through", { mode: "number" }),
  /** When the books were closed, to spot entries added later (a till that was offline). */
  booksClosedAt: bigint("books_closed_at", { mode: "number" }),
  /** Notification types the owner switched off, comma-separated (plans/research/notifications.md); "" = all on. */
  alertsOff: varchar("alerts_off", { length: 255 }).notNull().default(""),
  createdAt: createdAt(),
  ...editStamps(),
});

export type Business = typeof businesses.$inferSelect;
export type NewBusiness = typeof businesses.$inferInsert;
