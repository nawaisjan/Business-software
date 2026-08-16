import { eq, and, sql } from "drizzle-orm";
import { stockLedger, warehouses, type DbClient } from "@business-suite/db";

export interface ItemStockByWarehouseRow {
  warehouseId: string;
  warehouseName: string;
  stock: number;
}

export interface GetItemStockByWarehouseInput {
  businessId: string;
  itemId: string;
}

/**
 * Every warehouse the business has, each paired with this item's stock there (0 if
 * none has ever moved through it) — the per-warehouse breakdown the old single
 * combined number (listItemsWithStock's currentStock) couldn't show.
 */
export async function getItemStockByWarehouse(
  db: DbClient,
  input: GetItemStockByWarehouseInput,
): Promise<ItemStockByWarehouseRow[]> {
  const rows = await db
    .select({
      warehouseId: warehouses.id,
      warehouseName: warehouses.name,
      stock: sql<number>`COALESCE(SUM(${stockLedger.changeQty}), 0)`,
    })
    .from(warehouses)
    .leftJoin(stockLedger, and(eq(stockLedger.warehouseId, warehouses.id), eq(stockLedger.itemId, input.itemId)))
    .where(eq(warehouses.businessId, input.businessId))
    .groupBy(warehouses.id);

  return rows;
}
