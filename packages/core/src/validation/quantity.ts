import { z } from "zod";

/** Quantities keep at most 3 decimals (1.250 kg): plans/research/selling-in-parts.md. */
const QTY_DECIMALS = 1000;

/**
 * A bill line's quantity: whole or a part (1.5 kg). More than 3 decimals is refused, never rounded away;
 * leftovers of on-screen maths (0.1 × 3 = 0.30000000000000004) are cleaned to 0.3.
 */
export const lineQuantity = z
  .number()
  .positive("Quantity must be greater than 0")
  .refine((q) => Math.abs(q * QTY_DECIMALS - Math.round(q * QTY_DECIMALS)) < 1e-6, "Use at most 3 decimals in the quantity")
  .transform((q) => Math.round(q * QTY_DECIMALS) / QTY_DECIMALS);
