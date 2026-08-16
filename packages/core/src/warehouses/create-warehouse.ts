import { warehouses, type DbClient } from "@business-suite/db";
import { createWarehouseSchema, type CreateWarehouseInput } from "../validation/warehouse.schema";

export interface CreateWarehouseContext {
  businessId: string;
}

export async function createWarehouse(db: DbClient, ctx: CreateWarehouseContext, rawInput: CreateWarehouseInput) {
  const input = createWarehouseSchema.parse(rawInput);

  const [warehouse] = await db
    .insert(warehouses)
    .values({
      businessId: ctx.businessId,
      branchId: input.branchId,
      name: input.name,
      address: input.address,
    })
    .returning();

  if (!warehouse) {
    throw new Error("Failed to create warehouse");
  }

  return warehouse;
}
