import { z } from "zod";
import { PAYMENT_MODES } from "@business-suite/types";

const saleLineItemSchema = z.object({
  itemId: z.string().min(1),
  qty: z.number().positive("Quantity must be greater than 0"),
  unitPrice: z.number().nonnegative(),
});

/** items.min(1) is the server-side twin of the "can't save a sale with zero items" rule (§4.4). */
export const createSaleSchema = z.object({
  partyId: z.string().min(1).nullable(),
  branchId: z.string().min(1).optional(),
  date: z.number().int().positive(),
  items: z.array(saleLineItemSchema).min(1, "Add at least one item before saving"),
  discountPercent: z.number().min(0).max(100).optional(),
  discountFlat: z.number().nonnegative().optional(),
  taxPercent: z.number().min(0).max(100).optional(),
  paymentMode: z.enum(PAYMENT_MODES).optional(),
  notes: z.string().trim().optional(),
});

export type CreateSaleInput = z.infer<typeof createSaleSchema>;
