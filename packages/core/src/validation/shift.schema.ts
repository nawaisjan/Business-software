import { z } from "zod";

/** Rupees counted in the drawer. */
const counted = z.number({ invalid_type_error: "Enter the cash in the drawer" }).finite().min(0, "Enter the cash in the drawer (0 or more)");

export const openShiftSchema = z.object({ openingCounted: counted });

export const closeShiftSchema = z.object({
  shiftId: z.string().min(1),
  closingCounted: counted,
  note: z.string().trim().max(200).optional(),
});

export type OpenShiftInput = z.infer<typeof openShiftSchema>;
export type CloseShiftInput = z.infer<typeof closeShiftSchema>;
