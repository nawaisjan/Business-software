import { z } from "zod";
import { PARTY_TYPES, PROVINCES, type Province } from "@business-suite/types";
import { strnSchema, taxIdSchema } from "./tax-id";
import { hsCodeSchema } from "./item.schema";
import { fitsDecimals, MAX_QTY_DECIMALS } from "../inventory/unit-decimals";

/** A text cell: numbers become text, a missing cell stays missing (never the word "undefined"). */
const text = (max: number) => z.preprocess((v) => (v == null ? undefined : String(v)), z.string().trim().max(max).optional());
const requiredText = (max: number, message: string) =>
  z.preprocess((v) => (v == null ? undefined : String(v)), z.string({ required_error: message }).trim().min(1, message).max(max));

/** Excel stores 03001234567 typed as a number as 3001234567: give Pakistani mobiles their 0 back. */
const phone = z.preprocess((v) => {
  if (v == null) return undefined;
  const s = String(v).trim();
  return /^3\d{9}$/.test(s) ? `0${s}` : s;
}, z.string().max(30).optional());

/**
 * Spreadsheet rows: cells come back as whatever type the cell was, so numbers are coerced
 * ("500" and 500 both work). Blank cells are left out before parsing.
 */
export const importItemRowSchema = z.object({
  name: requiredText(120, "Name is required"),
  sku: text(60),
  category: text(60),
  unit: text(30),
  salePrice: z.coerce.number({ invalid_type_error: "Sale price must be a number" }).nonnegative("Sale price can't be negative"),
  purchasePrice: z.coerce
    .number({ invalid_type_error: "Purchase price must be a number" })
    .nonnegative("Purchase price can't be negative")
    .optional(),
  openingStock: z.coerce
    .number({ invalid_type_error: "Opening stock must be a number" })
    .nonnegative("Opening stock can't be negative")
    .refine((q) => fitsDecimals(q, MAX_QTY_DECIMALS), "Use at most 3 decimals in the opening stock")
    .default(0),
  minStockAlert: z.coerce
    .number({ invalid_type_error: "Reorder level must be a number" })
    .nonnegative()
    .refine((q) => fitsDecimals(q, MAX_QTY_DECIMALS), "Use at most 3 decimals in the reorder level")
    .optional(),
  /** A tax type's name, as in Settings → Sales tax; blank = the shop's default. */
  taxType: text(60),
  /** FBR's HS code; blank keeps what an existing item has. */
  hsCode: hsCodeSchema.optional(),
  /** A medicine's formula, "Paracetamol 500mg + Caffeine 65mg"; blank keeps what an existing item has. */
  formula: text(400),
});

export type ImportItemRow = z.infer<typeof importItemRowSchema>;

/** "Customer", "supplier", "Supplier/Vendor", "Both"… → the party type; blank = the default chosen on screen. */
const partyType = z.preprocess(
  (v) => {
    const s = String(v ?? "")
      .trim()
      .toLowerCase();
    if (!s) return undefined;
    if (s.startsWith("both") || s.startsWith("dono") || /cus.*sup|sup.*cus/.test(s)) return "both";
    if (s.startsWith("sup") || s.startsWith("ven")) return "supplier";
    if (s.startsWith("cus") || s.startsWith("cli")) return "customer";
    return s;
  },
  z.enum(PARTY_TYPES, { errorMap: () => ({ message: "Type must be Customer, Supplier or Both" }) }).optional(),
);

/** How people write each province (letters only, lower case). */
const PROVINCE_NAMES: Record<string, Province> = {
  punjab: "punjab",
  sindh: "sindh",
  sind: "sindh",
  kpk: "kpk",
  kp: "kpk",
  khyberpakhtunkhwa: "kpk",
  nwfp: "kpk",
  balochistan: "balochistan",
  baluchistan: "balochistan",
  islamabad: "islamabad",
  ict: "islamabad",
  islamabadcapitalterritory: "islamabad",
  gilgitbaltistan: "gilgit_baltistan",
  gb: "gilgit_baltistan",
  ajk: "ajk",
  azadkashmir: "ajk",
  azadjammuandkashmir: "ajk",
};

/** "Punjab", "KPK", "Khyber Pakhtunkhwa", "ICT"… → the province; blank = not given. */
const province = z.preprocess(
  (v) => {
    const s = String(v ?? "")
      .toLowerCase()
      .replace(/[^a-z]/g, "");
    return s ? (PROVINCE_NAMES[s] ?? s) : undefined;
  },
  z
    .enum(PROVINCES, { errorMap: () => ({ message: "Province must be Punjab, Sindh, KPK, Balochistan, Islamabad, GB or AJK" }) })
    .optional(),
);

export const importPartyRowSchema = z.object({
  name: requiredText(80, "Name is required"),
  phone,
  type: partyType,
  address: text(200),
  taxId: z.preprocess((v) => (v == null ? undefined : String(v)), taxIdSchema),
  strn: z.preprocess((v) => (v == null ? undefined : String(v)), strnSchema),
  province,
  area: text(60),
  openingBalance: z.coerce.number({ invalid_type_error: "Opening balance must be a number" }).finite().default(0),
  creditLimit: z.coerce
    .number({ invalid_type_error: "Credit limit must be a number" })
    .positive("Credit limit must be more than 0")
    .optional(),
  creditDays: z.coerce
    .number({ invalid_type_error: "Credit days must be a number" })
    .int("Credit days must be whole days")
    .min(0)
    .max(365)
    .optional(),
});

export type ImportPartyRow = z.infer<typeof importPartyRowSchema>;
