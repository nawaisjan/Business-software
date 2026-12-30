import { eq } from "drizzle-orm";
import { businesses, type DbClient } from "@business-suite/db";
import { blankToNull, decodeImage } from "../lib/image";
import { toBusinessProfile, type BusinessProfile } from "../onboarding/get-onboarding-status";
import {
  updateBillSettingsSchema,
  updateBusinessProfileSchema,
  updateStockSettingsSchema,
  type UpdateBillSettingsInput,
  type UpdateBusinessProfileInput,
  type UpdateStockSettingsInput,
} from "../validation/settings.schema";
import { updateRow } from "../lib/db";

export async function updateBusinessProfile(
  db: DbClient,
  businessId: string,
  rawInput: UpdateBusinessProfileInput,
): Promise<BusinessProfile> {
  const input = updateBusinessProfileSchema.parse(rawInput);

  const [business] = [
    await updateRow(db, businesses, businessId, {
      name: input.name,
      language: input.language,
      currency: input.currency,
      printerPreference: input.printerPreference,
      defaultCreditDays: input.defaultCreditDays,
      financialYearStartMonth: input.financialYearStartMonth,
      phone: blankToNull(input.phone),
      address: blankToNull(input.address),
      ntn: blankToNull(input.ntn),
      paymentDetails: blankToNull(input.paymentDetails),
    }),
  ];

  if (!business) {
    throw new Error("Business not found");
  }

  return toBusinessProfile(business);
}

/** How bills look (header, footer, language, logo and balance switches): one setting for every till. */
export async function updateBillSettings(
  db: DbClient,
  businessId: string,
  rawInput: UpdateBillSettingsInput,
): Promise<BusinessProfile> {
  const input = updateBillSettingsSchema.parse(rawInput);
  const business = await updateRow(db, businesses, businessId, {
    billHeader: blankToNull(input.billHeader),
    billFooter: blankToNull(input.billFooter),
    billLanguage: input.billLanguage,
    billShowLogo: input.billShowLogo,
    billShowBalance: input.billShowBalance,
    ...(input.showSaleProfit !== undefined && { showSaleProfit: input.showSaleProfit }),
    ...(input.costHintOnSale !== undefined && { costHintOnSale: input.costHintOnSale }),
    ...(input.costHintOnPos !== undefined && { costHintOnPos: input.costHintOnPos }),
    ...(input.billLineCode !== undefined && { billLineCode: input.billLineCode }),
    ...(input.billLineCategory !== undefined && { billLineCategory: input.billLineCategory }),
    ...(input.billLineDescription !== undefined && { billLineDescription: input.billLineDescription }),
    ...(input.billLineDiscount !== undefined && { billLineDiscount: input.billLineDiscount }),
    ...(input.billShowSaved !== undefined && { billShowSaved: input.billShowSaved }),
    ...(input.billAmountInWords !== undefined && { billAmountInWords: input.billAmountInWords }),
    ...(input.billSignatureLines !== undefined && { billSignatureLines: input.billSignatureLines }),
  });
  if (!business) throw new Error("Business not found");
  return toBusinessProfile(business);
}

/** Settings → Items: whether a sale may take stock below zero, and batch and expiry (one setting for every till). */
export async function updateStockSettings(
  db: DbClient,
  businessId: string,
  rawInput: UpdateStockSettingsInput,
): Promise<BusinessProfile> {
  const input = updateStockSettingsSchema.parse(rawInput);
  const business = await updateRow(db, businesses, businessId, {
    ...(input.stopSaleBelowZero !== undefined && { stopSaleBelowZero: input.stopSaleBelowZero }),
    ...(input.trackBatches !== undefined && { trackBatches: input.trackBatches }),
    ...(input.trackFormula !== undefined && { trackFormula: input.trackFormula }),
  });
  if (!business) throw new Error("Business not found");
  return toBusinessProfile(business);
}

/** The shop's pictures: its logo and its payment QR (printed on statements). */
export const BUSINESS_IMAGES = ["logo", "paymentQr"] as const;
export type BusinessImage = (typeof BUSINESS_IMAGES)[number];

/** Replaces (base64 JPEG/PNG, resized by the screen) or removes (null) one of the shop's pictures. */
export async function setBusinessImage(
  db: DbClient,
  businessId: string,
  kind: BusinessImage,
  base64: string | null,
): Promise<BusinessProfile> {
  const image = base64 ? decodeImage(base64) : null;
  const business = await updateRow(db, businesses, businessId, { [kind]: image });
  if (!business) throw new Error("Business not found");
  return toBusinessProfile(business);
}

/** One of the shop's pictures as base64, or null; fetched only when printing or editing it. */
export async function getBusinessImage(db: DbClient, businessId: string, kind: BusinessImage): Promise<string | null> {
  const [row] = await db.select({ image: businesses[kind] }).from(businesses).where(eq(businesses.id, businessId));
  return row?.image ? row.image.toString("base64") : null;
}
