import { z } from "zod";

const purchaseLineItemSchema = z.object({
  itemId: z.string().min(1),
  qty: z.number().positive("Quantity must be greater than 0"),
  unitCost: z.number().nonnegative(),
  /** The pack it was entered in (qty is still in base units); none = the base unit. */
  packingId: z.string().min(1).optional(),
});

/** items.min(1) mirrors the sale schema's "can't save with zero items" rule. */
export const createPurchaseSchema = z.object({
  partyId: z.string().min(1).nullable(),
  billNumber: z.string().trim().optional(),
  date: z.number().int().positive(),
  /** A discount on the whole bill: percent, or flat rupees (flat wins when both are given). */
  discountPercent: z.number().min(0).max(100).optional(),
  discountFlat: z.number().nonnegative().optional(),
  /** Extra charges on the supplier's bill (rupees), e.g. cartage; not taxed, added to the stock's cost. */
  charges: z.number().nonnegative().optional(),
  chargesLabel: z.string().trim().max(40, "Keep the charge name under 40 characters").optional(),
  notes: z.string().trim().max(255, "Keep the notes under 255 characters").optional(),
  items: z.array(purchaseLineItemSchema).min(1, "Add at least one item before saving"),
  /** Stock arrives in this warehouse (default: the till's). */
  warehouseId: z.string().min(1).optional(),
  /** The account money paid now comes out of (default: cash). */
  payingAccountId: z.string().min(1).optional(),
  /** Whether the supplier's prices include sales tax (default: the shop's setting). Ignored while the shop doesn't charge sales tax. */
  pricesIncludeTax: z.boolean().optional(),
  /** "Bring back": the deleted purchase this one is made again from. */
  remadeFromId: z.string().min(1).optional(),
});

export type CreatePurchaseInput = z.infer<typeof createPurchaseSchema>;
