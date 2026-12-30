import { z } from "zod";
import { fitsDecimals, MAX_QTY_DECIMALS } from "../inventory/unit-decimals";

/** Quantities keep at most 3 decimals (1.250 kg): plans/research/selling-in-parts.md. */
const SCALE = 10 ** MAX_QTY_DECIMALS;
const TOO_FINE = "Use at most 3 decimals in the quantity";
const clean = (q: number) => Math.round(q * SCALE) / SCALE;

/**
 * A bill line's quantity: whole or a part (1.5 kg). More than 3 decimals is refused, never rounded away;
 * leftovers of on-screen maths (0.1 × 3 = 0.30000000000000004) are cleaned to 0.3. Whether the item's
 * unit takes parts is checked against the database (inventory/qty-rules.ts).
 */
export const lineQuantity = z
  .number()
  .positive("Quantity must be greater than 0")
  .refine((q) => fitsDecimals(q, MAX_QTY_DECIMALS), TOO_FINE)
  .transform(clean);

/** A stock figure that may be 0 (opening stock, low-stock alert, what arrived), same 3-decimal rule. */
export const stockQuantity = (message = "Quantity can't be negative") =>
  z
    .number()
    .nonnegative(message)
    .refine((q) => fitsDecimals(q, MAX_QTY_DECIMALS), TOO_FINE)
    .transform(clean);
