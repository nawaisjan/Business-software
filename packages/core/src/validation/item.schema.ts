import { z } from "zod";
import { batchInputSchema } from "./batch.schema";
import { saltLineInputSchema } from "./formula.schema";
import { lineQuantity, stockQuantity } from "./quantity";
import { MAX_QTY_DECIMALS, fitsDecimals } from "../inventory/unit-decimals";

/** FBR's form of an HS code (PCT code): 3401.1100. */
export const HS_CODE_PATTERN = /^\d{4}\.\d{4}$/;

/**
 * FBR's HS code (PCT code), 8 digits as 3401.1100. Typed without the dot it gets one; a
 * spreadsheet cell Excel turned into the number 3401.11 gets its zeros back. Blank = none (null).
 */
export const hsCodeSchema = z
  .preprocess(
    (v) => (typeof v === "number" ? (Number.isInteger(v) ? String(v) : v.toFixed(4)) : v == null ? "" : v),
    z.string().transform((s) => s.replace(/\s/g, "")),
  )
  .transform((s) => (/^\d{8}$/.test(s) ? `${s.slice(0, 4)}.${s.slice(4)}` : s))
  .pipe(z.union([z.literal(""), z.string().regex(HS_CODE_PATTERN, "Enter the HS code like 3401.1100.")]))
  .transform((s) => s || null);

/** One pack on the item form: which unit, how many base units in it, its own barcode. */
export const itemPackSchema = z.object({
  id: z.string().min(1).optional(),
  unitId: z.string().min(1, "Pick a unit for the pack"),
  /** Base units in one pack; parts allowed when the item's unit takes them (1 Thaan = 22.5 Gaz, checked in core). */
  factor: z
    .number()
    .gt(1, "A pack holds more than 1 unit")
    .refine((n) => fitsDecimals(n, MAX_QTY_DECIMALS), "Use at most 3 decimals in the pack size"),
  barcode: z
    .string()
    .trim()
    .max(60)
    .optional()
    .transform((s) => s || undefined),
});
export type ItemPackInput = z.output<typeof itemPackSchema>;

/** Item code / SKU: typed, scanned or made with "Make code"; "" = none. */
const itemCodeSchema = z.string().trim().max(64, "Keep the code under 64 characters").optional();

export const createItemSchema = z.object({
  name: z.string().trim().min(1, "Item name is required"),
  sku: itemCodeSchema,
  category: z.string().trim().optional(),
  unit: z.string().trim().optional(),
  categoryId: z.string().min(1).optional(),
  brandId: z.string().min(1).nullable().optional(),
  unitId: z.string().min(1).optional(),
  /** The packs it comes in (Carton = 12); left out = unchanged. */
  packs: z.array(itemPackSchema).max(10).optional(),
  /** A service (no stock, no packs, no low-stock alert); left out = unchanged (new items: a product). */
  isService: z.boolean().optional(),
  /** Stock kept by batch and expiry (while the shop tracks batches); left out = unchanged. */
  hasBatch: z.boolean().optional(),
  /** A medicine's salts and strengths (checked by compositionSchema in core); left out = unchanged, [] = none. */
  composition: z.array(saltLineInputSchema).nullable().optional(),
  salePrice: z.number().nonnegative("Sale price can't be negative"),
  purchasePrice: z.number().nonnegative().optional(),
  wholesalePrice: z.number().nonnegative().optional(),
  minWholesaleQty: lineQuantity.optional(),
  openingStock: stockQuantity("Opening stock can't be negative").default(0),
  /** The opening stock's batch, for an item with a batch. */
  openingBatch: batchInputSchema.nullable().optional(),
  minStockAlert: stockQuantity().optional(),
  hsnCode: hsCodeSchema.optional(),
  /** Sales tax type; null = the shop's default type. */
  taxTypeId: z.string().min(1).nullable().optional(),
});

export type CreateItemInput = z.infer<typeof createItemSchema>;

/**
 * Same shape as createItemSchema minus openingStock — once an item exists, its
 * opening stock is a historical ledger entry, not a mutable field. Correcting it
 * means posting a manual_adjustment via Stock In/Out, never rewriting the item row.
 */
export const updateItemSchema = z.object({
  name: z.string().trim().min(1, "Item name is required"),
  /** Left out = unchanged. */
  sku: itemCodeSchema,
  categoryId: z.string().min(1).optional(),
  brandId: z.string().min(1).nullable().optional(),
  unitId: z.string().min(1).optional(),
  /** The packs it comes in (Carton = 12); left out = unchanged. */
  packs: z.array(itemPackSchema).max(10).optional(),
  /** A service (no stock, no packs, no low-stock alert); left out = unchanged (new items: a product). */
  isService: z.boolean().optional(),
  /** Stock kept by batch and expiry (while the shop tracks batches); left out = unchanged. */
  hasBatch: z.boolean().optional(),
  /** A medicine's salts and strengths (checked by compositionSchema in core); left out = unchanged, [] = none. */
  composition: z.array(saltLineInputSchema).nullable().optional(),
  salePrice: z.number().nonnegative("Sale price can't be negative"),
  purchasePrice: z.number().nonnegative().optional(),
  wholesalePrice: z.number().nonnegative().optional(),
  minWholesaleQty: lineQuantity.optional(),
  minStockAlert: stockQuantity().optional(),
  /** FBR's HS code; left out = unchanged, blank = none. */
  hsnCode: hsCodeSchema.optional(),
  /** Sales tax type; null = the shop's default type. */
  taxTypeId: z.string().min(1).nullable().optional(),
});

export type UpdateItemInput = z.infer<typeof updateItemSchema>;

/** The items a bulk action (Items → select → Delete, Restore, Set category) works on. */
export const itemIdsSchema = z.array(z.string().min(1)).min(1, "Select at least one item").max(10_000);

export const setItemsCategorySchema = z.object({
  itemIds: itemIdsSchema,
  /** null = no category. */
  categoryId: z.string().min(1).nullable(),
});

export type SetItemsCategoryInput = z.infer<typeof setItemsCategorySchema>;

/** A bill's Unit column: an item's unit, picked or changed. */
export const setItemUnitSchema = z.object({
  itemId: z.string().min(1),
  unitId: z.string().min(1),
  /** The unit the person saw when changing it; null = none. */
  currentUnitId: z.string().min(1).nullable(),
});

export type SetItemUnitInput = z.infer<typeof setItemUnitSchema>;
