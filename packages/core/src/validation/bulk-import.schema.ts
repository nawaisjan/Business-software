import { z } from "zod";

/**
 * A more forgiving twin of createItemSchema, used only for parsing spreadsheet rows —
 * Excel cells come back as whatever type the cell happened to be typed as, so numeric
 * fields get z.coerce.number() instead of z.number() to tolerate "500" as well as 500.
 */
export const bulkImportItemRowSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  sku: z.string().trim().optional(),
  category: z.string().trim().optional(),
  unit: z.string().trim().optional(),
  salePrice: z.coerce.number().nonnegative("Sale price can't be negative"),
  purchasePrice: z.coerce.number().nonnegative().optional(),
  openingStock: z.coerce.number().int().nonnegative().default(0),
  minStockAlert: z.coerce.number().int().nonnegative().optional(),
});

export type BulkImportItemRow = z.infer<typeof bulkImportItemRowSchema>;
