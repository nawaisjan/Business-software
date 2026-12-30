export const VIEW_MODES = ["simple", "growth", "pro"] as const;
export type ViewMode = (typeof VIEW_MODES)[number];

/**
 * Shop types offered at onboarding (each sets default categories/units — core/onboarding/
 * business-presets.ts). "retail" and "service" are older values kept valid for businesses
 * created before these presets; they're no longer offered.
 */
export const BUSINESS_TYPES = [
  "general_store",
  "pharmacy",
  "garments",
  "electronics",
  "wholesale",
  "other",
  "retail",
  "service",
  "mobile_shop",
  "hardware",
  "building_materials",
  "auto_parts",
  "shoes",
  "cosmetics",
  "agri",
  "bakery",
  "stationery",
] as const;
/** In the order the sign-up tiles show them ("other" last); plans/research/shop-types.md. */
export const ONBOARDING_BUSINESS_TYPES = [
  "general_store",
  "pharmacy",
  "mobile_shop",
  "electronics",
  "hardware",
  "building_materials",
  "auto_parts",
  "garments",
  "shoes",
  "cosmetics",
  "agri",
  "bakery",
  "stationery",
  "wholesale",
  "other",
] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const LANGUAGES = ["ur", "ur-roman", "en", "ps"] as const;
export type Language = (typeof LANGUAGES)[number];

/** "both" = a party we sell to and buy from; still one khata balance. */
export const PARTY_TYPES = ["customer", "supplier", "both"] as const;
export type PartyType = (typeof PARTY_TYPES)[number];

export const PAYMENT_DIRECTIONS = ["in", "out"] as const;
export type PaymentDirection = (typeof PAYMENT_DIRECTIONS)[number];

/** "split" = several tenders on one bill (see core invoice/create-sale.ts). */
export const PAYMENT_MODES = ["cash", "bank", "wallet", "cheque", "other", "split"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

/** A cheque waits as "pending" until it clears; only clearing touches the khata (plans/research/khata.md). */
export const CHEQUE_STATUSES = ["pending", "cleared", "bounced", "cancelled"] as const;
export type ChequeStatus = (typeof CHEQUE_STATUSES)[number];

export const PAYMENT_STATUSES = ["unpaid", "partial", "paid"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Which screen created the sale — drives the Sales list's "View" filter. */
/** Why a bill or entry was deleted (plans/research/bills.md "Deleted bills"): asked for on every delete. */
export const DELETE_REASONS = ["mistake", "duplicate", "customer_cancelled", "test", "other"] as const;
export type DeleteReason = (typeof DELETE_REASONS)[number];

/**
 * Entries whose delete is kept in the `deletions` record (plans/research/bills.md "Deleted bills"):
 * who, why, and the entry it was made again as. Sales keep theirs on the bill itself.
 */
export const DELETED_KINDS = [
  "expense",
  "money_entry",
  "party_payment",
  "purchase",
  "sale_return",
  "purchase_return",
  /** A stock in/out row (refId = the stock row). */
  "stock_adjustment",
  /** A pending cheque cancelled (refId = the cheque). */
  "cheque",
  /** A cleared cheque's clearing undone (refId = that clearing's khata row; a cheque can clear more than once). */
  "cheque_clearing",
  /** A manual books entry undone. */
  "manual_journal",
  /** A transfer taken back while on the way. */
  "stock_transfer",
] as const;
export type DeletedKind = (typeof DELETED_KINDS)[number];

export const SALE_CHANNELS = ["invoice", "pos"] as const;
export type SaleChannel = (typeof SALE_CHANNELS)[number];

export const STOCK_LEDGER_REASONS = [
  "opening_stock",
  "sale",
  "purchase",
  "sale_return",
  "purchase_return",
  "manual_adjustment",
  "transfer_in",
  "transfer_out",
  "sale_void",
  "purchase_void",
  "sale_return_void",
  "purchase_return_void",
  /** A stock in/out deleted later (the toast's quick Undo keeps "manual_adjustment"). */
  "adjustment_void",
  /** Value-only row (changeQty 0): sets an item's stock value without moving stock. See costing/. */
  "cost_revaluation",
] as const;
export type StockLedgerReason = (typeof STOCK_LEDGER_REASONS)[number];

/**
 * A stock transfer (plans/research/branches.md, B3): between two branches it is "in_transit" until
 * the receiving branch has taken in (or written off) everything, or the rest is sent back. Inside
 * one branch it is "received" at once. "cancelled": everything went back to where it came from.
 */
export const STOCK_TRANSFER_STATUSES = ["in_transit", "received", "cancelled"] as const;
export type StockTransferStatus = (typeof STOCK_TRANSFER_STATUSES)[number];

/**
 * Why stock was adjusted by hand (plans/research/accounting.md, "Stock adjustment reasons"):
 * each maps to its own account in the books (stock loss, shop use, owner took, stock gain).
 */
export const STOCK_ADJUSTMENT_REASONS = [
  "damaged",
  "expired",
  "lost",
  "shop_use",
  "owner_use",
  "count",
  "found",
  "other",
] as const;
export type StockAdjustmentReason = (typeof STOCK_ADJUSTMENT_REASONS)[number];
/** Which reasons fit stock coming in / going out ("count" and "other" fit both). */
export const STOCK_ADJUSTMENT_REASONS_BY_DIRECTION: Record<"in" | "out", readonly StockAdjustmentReason[]> = {
  out: ["damaged", "expired", "lost", "shop_use", "owner_use", "count", "other"],
  in: ["count", "found", "other"],
};

/**
 * How a return gives money back: cash from an account, credit on the khata, or (sale returns)
 * exchange credit applied in full to the next sale.
 */
export const REFUND_METHODS = ["cash", "khata", "exchange"] as const;
export type RefundMethod = (typeof REFUND_METHODS)[number];

export const USER_ROLES = ["owner", "admin", "cashier", "accountant", "stock_keeper"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const PRINTER_TYPES = ["a4", "thermal"] as const;
export type PrinterType = (typeof PRINTER_TYPES)[number];

/** Languages a bill can print in (plans/research/bills.md): the ones with every bill word translated. */
export const BILL_LANGUAGES = ["en", "ur", "ur-roman"] as const;
export type BillLanguage = (typeof BILL_LANGUAGES)[number];

/** Stock places: a branch's shop (its tills sell from here), its godowns, and the hidden place for stock on the way between branches. */
export const WAREHOUSE_KINDS = ["shop", "godown", "transit"] as const;
export type WarehouseKind = (typeof WAREHOUSE_KINDS)[number];

export const ACCOUNT_TYPES = ["cash", "bank", "wallet"] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

/**
 * How a tax type works on a bill (plans/research/sales-tax.md):
 * - charged: the shop charges it (standard 18%, reduced rates);
 * - paid_before: paid by the maker or importer (retail-price goods, medicines); the shop charges nothing more;
 * - exempt: no sales tax.
 */
export const TAX_KINDS = ["charged", "paid_before", "exempt"] as const;
export type TaxKind = (typeof TAX_KINDS)[number];

/** The five kinds of account in the books (plans/research/accounting.md). */
export const LEDGER_ACCOUNT_TYPES = ["asset", "liability", "equity", "income", "expense"] as const;
export type LedgerAccountType = (typeof LEDGER_ACCOUNT_TYPES)[number];

/**
 * What a system account is for: postings find accounts by role, never by name, so owners can
 * rename them. "cash_bank" and "expense" have one account per cash/bank account or category.
 */
export const LEDGER_ACCOUNT_ROLES = [
  "cash_bank",
  "receivable",
  "payable",
  "loan",
  "inventory",
  "input_tax",
  "tax_payable",
  "advance_tax_payable",
  "customer_credit",
  "sales",
  "other_income",
  "discount_received",
  "stock_gain",
  "cogs",
  "discount_allowed",
  "stock_loss",
  "cash_over_short",
  "bank_charges",
  "round_off",
  "expense",
  "owner_capital",
  "drawings",
  "opening_balance_equity",
  "retained_earnings",
] as const;
export type LedgerAccountRole = (typeof LEDGER_ACCOUNT_ROLES)[number];

/**
 * Money moved by hand on Cash & Bank (plans/research/accounting.md, step 4): the owner's own
 * money, loans, income that isn't from sales, and counting corrections.
 */
export const MONEY_ENTRY_KINDS = [
  "owner_in",
  "owner_out",
  "loan_taken",
  "loan_repaid",
  "other_income",
  "correction_in",
  "correction_out",
] as const;
export type MoneyEntryKind = (typeof MONEY_ENTRY_KINDS)[number];
/** Money in / money out, by kind. */
export const MONEY_IN_KINDS: readonly MoneyEntryKind[] = ["owner_in", "loan_taken", "other_income", "correction_in"];

/**
 * Where a business or customer is, as FBR lists them (plans/research/fbr-integration.md): a tax
 * invoice names both provinces, and FBR's Digital Invoicing needs them on every invoice.
 */
export const PROVINCES = ["punjab", "sindh", "kpk", "balochistan", "islamabad", "gilgit_baltistan", "ajk"] as const;
export type Province = (typeof PROVINCES)[number];

/** FBR Digital Invoicing for a business: off, testing with FBR's sandbox key, or sending real bills. */
export const FBR_MODES = ["off", "sandbox", "live"] as const;
export type FbrMode = (typeof FBR_MODES)[number];

/** Which FBR key: the sandbox (test) one or the production one. */
export const FBR_ENVS = ["sandbox", "live"] as const;
export type FbrEnv = (typeof FBR_ENVS)[number];

/**
 * A bill's FBR state (null = not for FBR): waiting, being sent, sent (has FBR's number), refused by
 * FBR (fix and send again), unknown (sent but no answer came back: check FBR's portal; never resent automatically),
 * or cancelled (the owner cancelled it at FBR; it keeps FBR's number).
 */
export const FBR_STATUSES = ["pending", "sending", "sent", "failed", "unknown", "cancelled"] as const;
export type FbrStatus = (typeof FBR_STATUSES)[number];

/** FBR lets a shop cancel a bill itself for this long; after that the Commissioner must approve it. */
export const FBR_CANCEL_MS = 72 * 3_600_000;
