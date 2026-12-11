import { and, asc, eq, isNull, ne } from "drizzle-orm";
import { branches, warehouses, type DbClient } from "@business-suite/db";

export interface ListWarehousesInput {
  businessId: string;
  /** Only this branch's places. */
  branchId?: string;
}

/**
 * Open stock places (shops and godowns, never the hidden transit place) with their branch's name,
 * branch by branch, each branch's shop first (plans/research/branches.md).
 */
export async function listWarehouses(db: DbClient, input: ListWarehousesInput) {
  const conditions = [eq(warehouses.businessId, input.businessId), isNull(warehouses.archivedAt), ne(warehouses.kind, "transit")];
  if (input.branchId) conditions.push(eq(warehouses.branchId, input.branchId));
  const rows = await db
    .select({
      id: warehouses.id,
      name: warehouses.name,
      kind: warehouses.kind,
      address: warehouses.address,
      branchId: warehouses.branchId,
      branchName: branches.name,
      branchCreatedAt: branches.createdAt,
    })
    .from(warehouses)
    .leftJoin(branches, eq(branches.id, warehouses.branchId))
    .where(and(...conditions))
    .orderBy(asc(branches.createdAt), asc(warehouses.createdAt), asc(warehouses.id));
  return rows
    .sort((a, b) => (a.branchId === b.branchId ? Number(a.kind !== "shop") - Number(b.kind !== "shop") : 0))
    .map(({ branchCreatedAt: _, ...w }) => w);
}

export type StockPlace = Awaited<ReturnType<typeof listWarehouses>>[number];
