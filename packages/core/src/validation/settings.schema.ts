import { z } from "zod";
import { BILL_LANGUAGES, LANGUAGES, PRINTER_TYPES } from "@business-suite/types";
import { businessDetailsSchema } from "./onboarding.schema";

export const updateBusinessProfileSchema = businessDetailsSchema.extend({
  name: z.string().trim().min(1, "Business name is required"),
  language: z.enum(LANGUAGES),
  currency: z.string().trim().min(1),
  printerPreference: z.enum(PRINTER_TYPES),
  /** Payment terms for customers without their own. */
  defaultCreditDays: z.number().int("Whole days only").min(0).max(365),
  /** Month the financial year starts (1-12): July in Pakistan. */
  financialYearStartMonth: z.number().int().min(1).max(12).optional(),
  /** How customers can pay (Raast ID, IBAN, wallet numbers); blank = not shown anywhere. */
  paymentDetails: z.string().trim().max(255, "Keep the payment details under 255 characters").optional(),
});

export type UpdateBusinessProfileInput = z.infer<typeof updateBusinessProfileSchema>;

/** How bills look on every till (plans/research/bills.md). Blank text = nothing printed. */
export const updateBillSettingsSchema = z.object({
  billHeader: z.string().trim().max(120, "Keep the line under the shop name under 120 characters").optional(),
  billFooter: z.string().trim().max(500, "Keep the bill footer under 500 characters").optional(),
  billLanguage: z.enum(BILL_LANGUAGES),
  billShowLogo: z.boolean(),
  billShowBalance: z.boolean(),
  /** Printed extras; left out: unchanged. */
  billShowSaved: z.boolean().optional(),
  billAmountInWords: z.boolean().optional(),
  billSignatureLines: z.boolean().optional(),
  /** Show the bill's profit while billing (owner's view, never printed). Left out: unchanged. */
  showSaleProfit: z.boolean().optional(),
  /** An ⓘ with the purchase price on each line, on the Sale invoice / POS (owner's view). Left out: unchanged. */
  costHintOnSale: z.boolean().optional(),
  costHintOnPos: z.boolean().optional(),
  /** Extra fields in the item table of a sale or purchase being entered. Left out: unchanged. */
  billLineCode: z.boolean().optional(),
  billLineCategory: z.boolean().optional(),
  billLineDescription: z.boolean().optional(),
  billLineDiscount: z.boolean().optional(),
});

export type UpdateBillSettingsInput = z.infer<typeof updateBillSettingsSchema>;

/** Settings → Items: how selling treats stock. */
/** Only the switches sent change. */
export const updateStockSettingsSchema = z
  .object({
    stopSaleBelowZero: z.boolean().optional(),
    trackBatches: z.boolean().optional(),
    trackFormula: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((on) => on !== undefined), "Nothing to change.");

export type UpdateStockSettingsInput = z.infer<typeof updateStockSettingsSchema>;
