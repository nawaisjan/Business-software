import { z } from "zod";

const purchaseReturnLineSchema = z.object({
  /** Against a purchase: its line. Without one: omit and give itemId + unitCost. */
  purchaseItemId: z.string().min(1).optional(),
  itemId: z.string().min(1).optional(),
  qty: z.number().int().positive("Quantity must be at least 1"),
  /** Rupees per unit — only without a purchase (with one it's the purchase rate). */
  unitCost: z.number().nonnegative().optional(),
});

export const createPurchaseReturnSchema = z
  .object({
    purchaseId: z.string().min(1).optional(),
    /** Without a purchase: the supplier (needed for a khata return). */
    partyId: z.string().min(1).nullable().optional(),
    date: z.number().int().positive(),
    lines: z.array(purchaseReturnLineSchema).min(1, "Choose at least one item to return"),
    /** Exchange credit is a sale-return idea; suppliers settle in cash or on the khata. */
    refundMethod: z.enum(["cash", "khata"]),
    reason: z.string().trim().max(200).optional(),
    /** "Bring back": the deleted return this one is made again from. */
    remadeFromId: z.string().min(1).optional(),
  })
  .superRefine((input, ctx) => {
    for (const [i, line] of input.lines.entries()) {
      const ok = input.purchaseId ? !!line.purchaseItemId : !!line.itemId && line.unitCost != null;
      if (!ok) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["lines", i],
          message: input.purchaseId ? "Pick the purchase line to return" : "Pick the item and its cost",
        });
      }
    }
  });

export type CreatePurchaseReturnInput = z.infer<typeof createPurchaseReturnSchema>;
