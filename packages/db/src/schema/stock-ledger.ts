import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId, quantity } from "./_helpers";
import { businesses } from "./businesses";
import { warehouses } from "./warehouses";
import { items } from "./items";
import { itemBatches } from "./item-batches";
import { STOCK_ADJUSTMENT_REASONS, STOCK_LEDGER_REASONS } from "@business-suite/types";

/**
 * APPEND-ONLY. Never UPDATE or DELETE a row here, ever.
 * Current stock for an item in a warehouse = SUM(changeQty) WHERE itemId + warehouseId match,
 * kept ready to read in stock_totals (stock-totals.ts); this table is the truth.
 * This is what makes two offline devices safe to both sell the same item while disconnected —
 * replaying both devices' events after reconnecting just adds more rows; nothing overwrites
 * anything, so there's no "last write wins" data loss. See §7 of the project brief.
 */
export const stockLedger = sqliteTable(
  "stock_ledger",
  {
    id: id(),
    businessId: foreignId("business_id")
      .notNull()
      .references(() => businesses.id),
    warehouseId: foreignId("warehouse_id")
      .notNull()
      .references(() => warehouses.id),
    itemId: foreignId("item_id")
      .notNull()
      .references(() => items.id),
    changeQty: quantity("change_qty").notNull(),
    reason: text("reason", { enum: STOCK_LEDGER_REASONS }).notNull(),
    refType: text("ref_type"),
    refId: text("ref_id"),
    /** Hand-made adjustments only (reason "manual_adjustment"): why, which decides the account
     * in the books; a reversal (undo) repeats the original's reason. */
    adjustmentReason: text("adjustment_reason", { enum: STOCK_ADJUSTMENT_REASONS }),
    note: text("note"),
    /** Paisa of stock value this movement adds (+) or removes (−). An item's stock value is
     * SUM(valueDelta) across all its rows and warehouses; its average cost is that value ÷
     * SUM(changeQty). Written only by packages/core/src/costing — see that module. */
    valueDelta: integer("value_delta").notNull().default(0),
    /** The batch this stock went into or came out of (plans/research/batches-and-expiry.md); NULL: no batch. */
    batchId: foreignId("batch_id").references(() => itemBatches.id),
    createdAt: createdAt(),
  },
  (t) => ({
    itemWarehouseIdx: index("stock_ledger_item_warehouse_idx").on(t.itemId, t.warehouseId),
    refIdx: index("stock_ledger_ref_idx").on(t.refType, t.refId),
  }),
);

export type StockLedgerEntry = typeof stockLedger.$inferSelect;
export type NewStockLedgerEntry = typeof stockLedger.$inferInsert;
