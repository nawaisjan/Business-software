import { eq } from "drizzle-orm";
import { warehouses, type DbClient } from "@business-suite/db";

export interface ListWarehousesInput {
  businessId: string;
}

export async function listWarehouses(db: DbClient, input: ListWarehousesInput) {
  return db.select().from(warehouses).where(eq(warehouses.businessId, input.businessId));
}
