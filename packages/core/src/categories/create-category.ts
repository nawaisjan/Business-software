import { categories, type DbClient } from "@business-suite/db";
import { createCategorySchema, type CreateCategoryInput } from "../validation/category.schema";

export interface CreateCategoryContext {
  businessId: string;
}

export async function createCategory(db: DbClient, ctx: CreateCategoryContext, rawInput: CreateCategoryInput) {
  const input = createCategorySchema.parse(rawInput);

  const [category] = await db
    .insert(categories)
    .values({ businessId: ctx.businessId, name: input.name })
    .returning();

  if (!category) {
    throw new Error("Failed to create category");
  }

  return category;
}
