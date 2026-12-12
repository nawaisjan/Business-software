import { z } from "zod";
import { DELETE_REASONS } from "@business-suite/types";

/** Why a bill or entry is deleted (plans/research/bills.md "Deleted bills"): a reason, and a note for "Other". */
export const deleteReasonSchema = z
  .object({
    reason: z.enum(DELETE_REASONS, { errorMap: () => ({ message: "Pick why you are deleting it" }) }),
    note: z.string().trim().max(200, "Keep the note under 200 characters").optional(),
  })
  .refine((v) => v.reason !== "other" || !!v.note, { message: "Write why you are deleting it", path: ["note"] });

export type DeleteReasonInput = z.infer<typeof deleteReasonSchema>;
