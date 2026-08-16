import { eq } from "drizzle-orm";
import { categories, type DbClient } from "@business-suite/db";

export interface ListCategoriesInput {
  businessId: string;
}

export async function listCategories(db: DbClient, input: ListCategoriesInput) {
  return db.select().from(categories).where(eq(categories.businessId, input.businessId));
}
