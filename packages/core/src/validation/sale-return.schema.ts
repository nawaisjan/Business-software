import { z } from "zod";
import { REFUND_METHODS } from "@business-suite/types";

const returnLineSchema = z.object({
  /** Against a bill: the sale line. Without a bill: omit and give itemId + unitRefund. */
  saleItemId: z.string().min(1).optional(),
  itemId: z.string().min(1).optional(),
  qty: z.number().int().positive("Quantity must be at least 1"),
  /** Rupees per unit — only for returns without a bill (with a bill it comes from the sale). */
  unitRefund: z.number().nonnegative().optional(),
  /** false = damaged / not resellable: the stock doesn't come back. */
  restock: z.boolean(),
});

export const createSaleReturnSchema = z
  .object({
    /** The original sale; omit for a return without the bill. */
    saleId: z.string().min(1).optional(),
    /** Without a bill: the customer (needed for a khata refund). With a bill it comes from the sale. */
    partyId: z.string().min(1).nullable().optional(),
    date: z.number().int().positive(),
    lines: z.array(returnLineSchema).min(1, "Choose at least one item to return"),
    refundMethod: z.enum(REFUND_METHODS),
    reason: z.string().trim().max(200).optional(),
    /** "Bring back": the deleted return this one is made again from. */
    remadeFromId: z.string().min(1).optional(),
  })
  .superRefine((input, ctx) => {
    for (const [i, line] of input.lines.entries()) {
      const ok = input.saleId ? !!line.saleItemId : !!line.itemId && line.unitRefund != null;
      if (!ok) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["lines", i],
          message: input.saleId ? "Pick the sale line to return" : "Pick the item and its refund price",
        });
      }
    }
  });

export type CreateSaleReturnInput = z.infer<typeof createSaleReturnSchema>;
