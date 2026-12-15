import { z } from "zod";

/** A discount on a whole bill or on one of its lines: percent, or flat rupees (flat wins when both are given). */
export const discountFields = {
  discountPercent: z.number().min(0).max(100).optional(),
  discountFlat: z.number().nonnegative().optional(),
};
