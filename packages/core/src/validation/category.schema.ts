import { z } from "zod";

export const createCategorySchema = z.object({
  name: z.string().trim().min(1, "Category name is required"),
});

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
