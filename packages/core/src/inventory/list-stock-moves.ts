import { and, desc, eq, gte, inArray, lt, ne, type SQL } from "drizzle-orm";
import { items, stockLedger, warehouses, type DbClient } from "@business-suite/db";
import { searchItemIds } from "../search/full-text";
import { STOCK_MOVE_KINDS, listStockMovesSchema, type ListStockMovesInput } from "../validation/inventory.schema";
import type { ItemLedgerRow } from "../reports/get-item-ledger";
import { isHandMadeStock, undoneStockRows } from "./void-stock-adjustment";

export interface StockMoveRow extends Omit<ItemLedgerRow, "runningStock"> {
  itemId: string;
  itemName: string;
  /** A stock in/out not undone yet: it can be deleted (owner/admin). */
  deletable: boolean;
}

/**
 * Items → Stock, the shop's stock book (plans/research/items-and-stock.md): every movement of
 * every item in the period, newest first. Quantities only, never values, so anyone who can see
 * items can see it. Value-only rows (cost revaluation) move no stock and are left out.
 */
export async function listStockMoves(
  db: DbClient,
  businessId: string,
  raw: ListStockMovesInput,
): Promise<{ rows: StockMoveRow[]; more: boolean }> {
  const input = listStockMovesSchema.parse(raw);
  const conditions: SQL[] = [
    eq(stockLedger.businessId, businessId),
    gte(stockLedger.createdAt, input.start),
    lt(stockLedger.createdAt, input.end),
    ne(stockLedger.changeQty, 0),
  ];
  if (input.kind) conditions.push(inArray(stockLedger.reason, [...STOCK_MOVE_KINDS[input.kind]]));
  if (input.warehouseId) conditions.push(eq(stockLedger.warehouseId, input.warehouseId));
  if (input.search) {
    const itemIds = await searchItemIds(db, businessId, input.search, 500);
    if (itemIds.length === 0) return { rows: [], more: false };
    conditions.push(inArray(stockLedger.itemId, itemIds));
  }

  const rows = await db
    .select({
      id: stockLedger.id,
      date: stockLedger.createdAt,
      itemId: stockLedger.itemId,
      itemName: items.name,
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
    .innerJoin(items, eq(items.id, stockLedger.itemId))
    .innerJoin(warehouses, eq(warehouses.id, stockLedger.warehouseId))
    .where(and(...conditions))
    // The id breaks ties, so pages never repeat or skip a row with the same time.
    .orderBy(desc(stockLedger.createdAt), desc(stockLedger.id))
    .limit(input.limit + 1)
    .offset(input.offset);

  const page = rows.slice(0, input.limit);
  const undone = await undoneStockRows(
    db,
    businessId,
    page.filter(isHandMadeStock).map((r) => r.id),
  );
  return {
    rows: page.map((r) => ({ ...r, deletable: isHandMadeStock(r) && !undone.has(r.id) })),
    more: rows.length > input.limit,
  };
}
