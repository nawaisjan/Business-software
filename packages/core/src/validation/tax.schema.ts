import { z } from "zod";
import { TAX_KINDS } from "@business-suite/types";

/** Settings → Sales tax (plans/research/sales-tax.md). */
export const updateTaxSettingsSchema = z.object({
  salesTaxEnabled: z.boolean(),
  pricesIncludeTax: z.boolean(),
  strn: z
    .string()
    .trim()
    .max(20)
    .regex(/^[0-9A-Za-z-]*$/, "STRN can only contain letters, digits and dashes")
    .optional(),
});

export type UpdateTaxSettingsInput = z.infer<typeof updateTaxSettingsSchema>;

/** Add (no id) or edit a tax type. The rate is a percent, e.g. 18 or 0.5. */
export const saveTaxTypeSchema = z
  .object({
    id: z.string().min(1).optional(),
    name: z.string().trim().min(1, "Give the tax type a name").max(60, "Keep the name under 60 characters"),
    ratePercent: z
      .number({ required_error: "Enter the rate", invalid_type_error: "Enter the rate" })
      .min(0, "The rate can't be negative")
      .max(100, "The rate can't be more than 100%")
      .refine((r) => Math.abs(r * 100 - Math.round(r * 100)) < 1e-6, "Use at most two decimals"),
    kind: z.enum(TAX_KINDS),
    /** Make this the type for items that have none of their own. */
    isDefault: z.boolean().optional(),
  })
  .refine((t) => t.kind !== "exempt" || t.ratePercent === 0, { message: "Exempt items have no tax rate", path: ["ratePercent"] });

export type SaveTaxTypeInput = z.infer<typeof saveTaxTypeSchema>;
