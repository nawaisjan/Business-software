import { z } from "zod";

/** A batch as printed on the box (plans/research/batches-and-expiry.md): its number and expiry. */
export const batchInputSchema = z.object({
  batchNo: z.string().trim().min(1, "Type the batch number").max(40, "Keep the batch number under 40 characters"),
  /** The day it expires (ms): a month as printed is that month's last day (inventory/expiry.ts). */
  expiresOn: z.number().int().positive("Type the expiry month like 08/27").nullable().optional(),
  manufacturedOn: z.number().int().positive().nullable().optional(),
});

export type BatchInput = z.infer<typeof batchInputSchema>;

/** Fixing a batch's number or expiry, or stopping it from being sold (a recall). */
export const updateBatchSchema = batchInputSchema.extend({
  batchId: z.string().min(1),
  stopped: z.boolean(),
});

export type UpdateBatchInput = z.infer<typeof updateBatchSchema>;
