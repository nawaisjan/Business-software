import { z } from "zod";

/** Moves stock from one warehouse to another — see transfer-stock.ts for the paired-entry mechanics. */
export const transferStockSchema = z
  .object({
    itemId: z.string().min(1),
    fromWarehouseId: z.string().min(1),
    toWarehouseId: z.string().min(1),
    qty: z.number().int().positive("Quantity must be greater than 0"),
    notes: z.string().trim().optional(),
    date: z.number().int().positive(),
  })
  .refine((input) => input.fromWarehouseId !== input.toWarehouseId, {
    message: "Source and destination warehouse must be different",
    path: ["toWarehouseId"],
  });

export type TransferStockInput = z.infer<typeof transferStockSchema>;

/** The single-item, quick-adjust counterpart to bulk-update-items.ts's spreadsheet-style adjustment. */
export const adjustItemStockSchema = z.object({
  itemId: z.string().min(1),
  warehouseId: z.string().min(1),
  direction: z.enum(["in", "out"]),
  qty: z.number().int().positive("Quantity must be greater than 0"),
  date: z.number().int().positive(),
});

export type AdjustItemStockInput = z.infer<typeof adjustItemStockSchema>;
