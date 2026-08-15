import { z } from "zod";

const purchaseLineItemSchema = z.object({
  itemId: z.string().min(1),
  qty: z.number().positive("Quantity must be greater than 0"),
  unitCost: z.number().nonnegative(),
});

/** items.min(1) mirrors the sale schema's "can't save with zero items" rule. */
export const createPurchaseSchema = z.object({
  partyId: z.string().min(1).nullable(),
  billNumber: z.string().trim().optional(),
  date: z.number().int().positive(),
  items: z.array(purchaseLineItemSchema).min(1, "Add at least one item before saving"),
});

export type CreatePurchaseInput = z.infer<typeof createPurchaseSchema>;
