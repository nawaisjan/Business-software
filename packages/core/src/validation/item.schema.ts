import { z } from "zod";

export const createItemSchema = z.object({
  name: z.string().trim().min(1, "Item name is required"),
  sku: z.string().trim().optional(),
  category: z.string().trim().optional(),
  unit: z.string().trim().optional(),
  salePrice: z.number().nonnegative("Sale price can't be negative"),
  purchasePrice: z.number().nonnegative().optional(),
  openingStock: z.number().int().nonnegative().default(0),
  minStockAlert: z.number().int().nonnegative().optional(),
  hsnCode: z.string().trim().optional(),
});

export type CreateItemInput = z.infer<typeof createItemSchema>;
