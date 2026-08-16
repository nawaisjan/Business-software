import { units, type DbClient } from "@business-suite/db";
import { createUnitSchema, type CreateUnitInput } from "../validation/unit.schema";

export interface CreateUnitContext {
  businessId: string;
}

export async function createUnit(db: DbClient, ctx: CreateUnitContext, rawInput: CreateUnitInput) {
  const input = createUnitSchema.parse(rawInput);

  const [unit] = await db
    .insert(units)
    .values({ businessId: ctx.businessId, name: input.name })
    .returning();

  if (!unit) {
    throw new Error("Failed to create unit");
  }

  return unit;
}
