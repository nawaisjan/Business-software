import { and, eq, asc } from "drizzle-orm";
import { stockLedger, warehouses, type DbClient } from "@business-suite/db";

export interface ItemLedgerRow {
  id: string;
  date: number;
  warehouseId: string;
  warehouseName: string;
  /** opening_stock / sale / purchase / sale_return / purchase_return / manual_adjustment / transfer_in / transfer_out */
  reason: string;
  refType: string | null;
  refId: string | null;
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
      changeQty: stockLedger.changeQty,
    })
    .from(stockLedger)
    .innerJoin(warehouses, eq(warehouses.id, stockLedger.warehouseId))
    .where(and(eq(stockLedger.businessId, input.businessId), eq(stockLedger.itemId, input.itemId)))
    .orderBy(asc(stockLedger.createdAt));

  let runningStock = 0;
  return entries.map((entry) => {
    runningStock += entry.changeQty;
    return { ...entry, runningStock };
  });
}
