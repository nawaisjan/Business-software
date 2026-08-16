export const VIEW_MODES = ["simple", "growth", "pro"] as const;
export type ViewMode = (typeof VIEW_MODES)[number];

export const BUSINESS_TYPES = ["retail", "wholesale", "service", "other"] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const LANGUAGES = ["ur", "ur-roman", "en", "ps"] as const;
export type Language = (typeof LANGUAGES)[number];

export const PARTY_TYPES = ["customer", "supplier"] as const;
export type PartyType = (typeof PARTY_TYPES)[number];

export const PAYMENT_DIRECTIONS = ["in", "out"] as const;
export type PaymentDirection = (typeof PAYMENT_DIRECTIONS)[number];

export const PAYMENT_MODES = ["cash", "bank", "cheque", "other"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export const PAYMENT_STATUSES = ["unpaid", "partial", "paid"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Which screen created the sale — drives the Sales list's "View" filter. */
export const SALE_CHANNELS = ["invoice", "pos"] as const;
export type SaleChannel = (typeof SALE_CHANNELS)[number];

export const SYNC_STATUSES = ["pending", "synced", "failed"] as const;
export type SyncStatus = (typeof SYNC_STATUSES)[number];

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
] as const;
export type StockLedgerReason = (typeof STOCK_LEDGER_REASONS)[number];

export const USER_ROLES = ["owner", "admin", "cashier"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const PRINTER_TYPES = ["a4", "thermal"] as const;
export type PrinterType = (typeof PRINTER_TYPES)[number];
