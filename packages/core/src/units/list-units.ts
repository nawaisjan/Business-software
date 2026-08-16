import { eq } from "drizzle-orm";
import { units, type DbClient } from "@business-suite/db";

export interface ListUnitsInput {
  businessId: string;
}

export async function listUnits(db: DbClient, input: ListUnitsInput) {
  return db.select().from(units).where(eq(units.businessId, input.businessId));
}
