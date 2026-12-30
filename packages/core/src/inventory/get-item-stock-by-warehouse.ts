import { eq, and, sql, asc, isNull, ne } from "drizzle-orm";
import { branches, stockTotals, warehouses, type DbClient } from "@business-suite/db";

export interface ItemStockByWarehouseRow {
  warehouseId: string;
  warehouseName: string;
  /** The branch the place belongs to (shown once there is more than one). */
  branchId: string | null;
  branchName: string | null;
  stock: number;
}

export interface GetItemStockByWarehouseInput {
  businessId: string;
  itemId: string;
}

/**
 * Every open stock place, each paired with this item's stock there (0 if none has ever moved
 * through it), branch by branch with each branch's shop first. Closed places are left out: a
 * place can only be closed when empty.
 */
export async function getItemStockByWarehouse(
  db: DbClient,
  input: GetItemStockByWarehouseInput,
): Promise<ItemStockByWarehouseRow[]> {
  const rows = await db
    .select({
      warehouseId: warehouses.id,
      warehouseName: warehouses.name,
      branchId: warehouses.branchId,
      branchName: branches.name,
      stock: sql<number>`ROUND(COALESCE(SUM(${stockTotals.qty}), 0), 3)`,
    })
    .from(warehouses)
    .leftJoin(branches, eq(branches.id, warehouses.branchId))
    .leftJoin(stockTotals, and(eq(stockTotals.warehouseId, warehouses.id), eq(stockTotals.itemId, input.itemId)))
    .where(and(eq(warehouses.businessId, input.businessId), isNull(warehouses.archivedAt), ne(warehouses.kind, "transit")))
    .groupBy(warehouses.id, branches.id, branches.name, branches.createdAt)
    .orderBy(
      asc(branches.createdAt),
      asc(branches.id),
      sql`CASE WHEN ${warehouses.kind} = 'shop' THEN 0 ELSE 1 END`,
      asc(warehouses.createdAt),
      asc(warehouses.name),
    );

  return rows;
}
