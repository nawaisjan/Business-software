import { z } from "zod";

export const createItemSchema = z.object({
  name: z.string().trim().min(1, "Item name is required"),
  sku: z.string().trim().optional(),
  category: z.string().trim().optional(),
  unit: z.string().trim().optional(),
  categoryId: z.string().min(1).optional(),
  unitId: z.string().min(1).optional(),
  secondaryUnitId: z.string().min(1).optional(),
  unitConversionFactor: z.number().int().positive().optional(),
  salePrice: z.number().nonnegative("Sale price can't be negative"),
  purchasePrice: z.number().nonnegative().optional(),
  wholesalePrice: z.number().nonnegative().optional(),
  minWholesaleQty: z.number().int().positive().optional(),
  openingStock: z.number().int().nonnegative().default(0),
  minStockAlert: z.number().int().nonnegative().optional(),
  hsnCode: z.string().trim().optional(),
});

export type CreateItemInput = z.infer<typeof createItemSchema>;

/**
 * Same shape as createItemSchema minus openingStock — once an item exists, its
 * opening stock is a historical ledger entry, not a mutable field. Correcting it
 * means posting a manual_adjustment via Stock In/Out, never rewriting the item row.
 */
export const updateItemSchema = z.object({
  name: z.string().trim().min(1, "Item name is required"),
  categoryId: z.string().min(1).optional(),
  unitId: z.string().min(1).optional(),
  secondaryUnitId: z.string().min(1).optional(),
  unitConversionFactor: z.number().int().positive().optional(),
  salePrice: z.number().nonnegative("Sale price can't be negative"),
  purchasePrice: z.number().nonnegative().optional(),
  wholesalePrice: z.number().nonnegative().optional(),
  minWholesaleQty: z.number().int().positive().optional(),
  minStockAlert: z.number().int().nonnegative().optional(),
});

export type UpdateItemInput = z.infer<typeof updateItemSchema>;
