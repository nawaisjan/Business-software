import { and, ne, eq, asc } from "drizzle-orm";
import { stockLedger, warehouses, type DbClient } from "@business-suite/db";
import type { StockAdjustmentReason } from "@business-suite/types";

export interface ItemLedgerRow {
  id: string;
  date: number;
  warehouseId: string;
  warehouseName: string;
  /** A STOCK_LEDGER_REASONS value. */
  reason: string;
  refType: string | null;
  refId: string | null;
  adjustmentReason: StockAdjustmentReason | null;
  note: string | null;
  changeQty: number;
  runningStock: number;
}

export interface GetItemLedgerInput {
  businessId: string;
  itemId: string;
}

/**
 * Mirrors get-party-statement.ts exactly, computed from stock_ledger instead of
 * ledger_events. runningStock is the item's total across every warehouse combined
 * (each row also carries its own warehouseId/warehouseName so the table can show
 * *where* each movement happened without needing a separate per-warehouse total).
 */
export async function getItemLedger(db: DbClient, input: GetItemLedgerInput): Promise<ItemLedgerRow[]> {
  const entries = await db
    .select({
      id: stockLedger.id,
      date: stockLedger.createdAt,
      warehouseId: stockLedger.warehouseId,
      warehouseName: warehouses.name,
      reason: stockLedger.reason,
      refType: stockLedger.refType,
      refId: stockLedger.refId,
      adjustmentReason: stockLedger.adjustmentReason,
      note: stockLedger.note,
      changeQty: stockLedger.changeQty,
    })
    .from(stockLedger)
    .innerJoin(warehouses, eq(warehouses.id, stockLedger.warehouseId))
    .where(
      and(
        eq(stockLedger.businessId, input.businessId),
        eq(stockLedger.itemId, input.itemId),
        // Value-only rows (cost revaluation) move no stock — not a movement to show.
        ne(stockLedger.changeQty, 0),
      ),
    )
    .orderBy(asc(stockLedger.createdAt));

  let runningStock = 0;
  return entries.map((entry) => {
    runningStock += entry.changeQty;
    return { ...entry, runningStock };
  });
}
