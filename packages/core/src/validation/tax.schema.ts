import { z } from "zod";
import { PROVINCES, TAX_KINDS } from "@business-suite/types";
import { strnSchema } from "./tax-id";

/** A tax rate in percent, e.g. 18 or 0.5 (stored in hundredths of a percent). */
const percentSchema = z
  .number({ required_error: "Enter the rate", invalid_type_error: "Enter the rate" })
  .min(0, "The rate can't be negative")
  .max(100, "The rate can't be more than 100%")
  .refine((r) => Math.abs(r * 100 - Math.round(r * 100)) < 1e-6, "Use at most two decimals");

/** Settings → Sales tax (plans/research/sales-tax.md, fbr-integration.md). Left out = unchanged. */
export const updateTaxSettingsSchema = z.object({
  salesTaxEnabled: z.boolean(),
  pricesIncludeTax: z.boolean(),
  strn: strnSchema,
  province: z.enum(PROVINCES).nullable().optional(),
  /** Further tax on bills to buyers with no STRN. */
  furtherTaxPercent: percentSchema.optional(),
  /** Advance income tax (236H) on bills to customers marked for it; works with sales tax off too. */
  advanceTaxPercent: percentSchema.optional(),
});

export type UpdateTaxSettingsInput = z.infer<typeof updateTaxSettingsSchema>;

/** Add (no id) or edit a tax type. The rate is a percent, e.g. 18 or 0.5. */
/** An FBR detail: trimmed, blank = none (null); left out = unchanged. */
const fbrText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => s || null)
    .nullable()
    .optional();

export const saveTaxTypeSchema = z
  .object({
    id: z.string().min(1).optional(),
    name: z.string().trim().min(1, "Give the tax type a name").max(60, "Keep the name under 60 characters"),
    ratePercent: percentSchema,
    kind: z.enum(TAX_KINDS),
    /** Make this the type for items that have none of their own. */
    isDefault: z.boolean().optional(),
    /** FBR's sale type, exactly as FBR's list has it; blank = from the kind and rate. Left out = unchanged. */
    fbrSaleType: fbrText(120),
    /** FBR's SRO / schedule and its item serial number (reduced, zero-rated and exempt goods). */
    fbrSroScheduleNo: fbrText(60),
    fbrSroItemSerialNo: fbrText(60),
  })
  .refine((t) => t.kind !== "exempt" || t.ratePercent === 0, { message: "Exempt items have no tax rate", path: ["ratePercent"] });

export type SaveTaxTypeInput = z.infer<typeof saveTaxTypeSchema>;
