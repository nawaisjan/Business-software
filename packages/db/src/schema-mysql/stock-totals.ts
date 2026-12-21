// GENERATED from src/schema/stock-totals.ts by scripts/generate-mysql-schema.mjs — do not edit by hand.
import { mysqlTable, bigint, index, primaryKey } from "drizzle-orm/mysql-core";
import { foreignId } from "./_helpers";

/**
 * Each item's stock in each place, ready to read: the sum of its stock_ledger rows, kept by the
 * ledger's insert trigger in the same transaction (sync-triggers.ts, sync-triggers-mysql.ts).
 * The ledger stays the truth: never write here by hand. Each device keeps its own (not synced),
 * and any total that doesn't match the ledger is put right at startup (stock-totals.ts).
 */
export const stockTotals = mysqlTable(
  "stock_totals",
  {
    itemId: foreignId("item_id").notNull(),
    warehouseId: foreignId("warehouse_id").notNull(),
    businessId: foreignId("business_id").notNull(),
    /** SUM(stock_ledger.change_qty) */
    qty: bigint("qty", { mode: "number" }).notNull(),
    /** SUM(stock_ledger.value_delta), paisa */
    value: bigint("value", { mode: "number" }).notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.itemId, t.warehouseId, t.businessId] }),
    businessIdx: index("stock_totals_business_idx").on(t.businessId),
  }),
);
