/**
 * How each table syncs (plans/research/sync-ready-data.md). Every table is listed — a test fails
 * when one is missing — so a new table is a deliberate choice:
 * - editable: synced; rows carry edit stamps (`editStamps()`), changes merge per field, latest wins.
 * - append: synced; rows are only ever inserted (ledgers, bill lines, audit), so never in conflict.
 * - local: this device's working state; never synced.
 * Synced rows are never deleted — corrections are new rows, voids and archives are flags.
 */
export const SYNC_TABLES = {
  businesses: "editable",
  branches: "editable",
  warehouses: "editable",
  devices: "editable",
  users: "editable",
  accounts: "editable",
  ledger_accounts: "editable",
  categories: "editable",
  units: "editable",
  brands: "editable",
  tax_types: "editable",
  items: "editable",
  item_packings: "editable",
  item_batches: "editable",
  item_branches: "editable",
  parties: "editable",
  cheques: "editable",
  expenses: "editable",
  loans: "editable",
  money_entries: "editable",
  manual_journals: "editable",
  shifts: "editable",
  sales: "editable",
  purchases: "editable",
  sale_returns: "editable",
  purchase_returns: "editable",
  stock_transfers: "editable",
  deletions: "editable",

  sale_items: "append",
  purchase_items: "append",
  sale_return_items: "append",
  purchase_return_items: "append",
  stock_transfer_items: "append",
  stock_ledger: "append",
  ledger_events: "append",
  account_ledger: "append",
  journal_entries: "append",
  journal_lines: "append",
  payments: "append",
  payment_links: "append",
  audit_log: "append",

  sync_queue: "local",
  sync_state: "local",
  this_device: "local",
  number_series: "local",
  stock_totals: "local",
  held_bills: "local",
  user_drafts: "local",
  pin_lockouts: "local",
} as const satisfies Record<string, "editable" | "append" | "local">;

export type SyncTableName = keyof typeof SYNC_TABLES;

/**
 * Synced tables without a `business_id`: the parent document that owns each row (the column
 * that points at it, and its table). The server finds the business through it.
 */
export const SYNC_OWNERS = {
  sale_items: { column: "sale_id", table: "sales" },
  purchase_items: { column: "purchase_id", table: "purchases" },
  sale_return_items: { column: "return_id", table: "sale_returns" },
  purchase_return_items: { column: "return_id", table: "purchase_returns" },
  stock_transfer_items: { column: "transfer_id", table: "stock_transfers" },
} as const satisfies Partial<Record<SyncTableName, { column: string; table: SyncTableName }>>;
