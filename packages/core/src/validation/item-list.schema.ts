import { z } from "zod";

/** The lists items pick from (plans/research/items-and-stock.md), edited in Settings → Items. */
export const ITEM_LIST_KINDS = ["categories", "brands", "units"] as const;
export type ItemListKind = (typeof ITEM_LIST_KINDS)[number];

/** Adds (no id) or renames an entry; parentId only for categories (one level: "Tea" under "Grocery"). */
export const saveItemListEntrySchema = z.object({
  kind: z.enum(ITEM_LIST_KINDS),
  id: z.string().min(1).optional(),
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(60)
    .transform((s) => s.replace(/\s+/g, " ")),
  parentId: z.string().min(1).nullable().optional(),
  /** Units only: FBR's unit name (its list), blank = FBR's "Numbers, pieces, units"; left out = unchanged. */
  fbrUom: z
    .string()
    .trim()
    .max(100)
    .transform((s) => s || null)
    .nullable()
    .optional(),
  /** Units only: decimals a quantity may have (0 = whole numbers); left out = guessed from the name when new, unchanged on edit. */
  decimals: z.number().int().min(0).max(3).optional(),
});
export type SaveItemListEntryInput = z.input<typeof saveItemListEntrySchema>;

export const archiveItemListEntrySchema = z.object({
  kind: z.enum(ITEM_LIST_KINDS),
  id: z.string().min(1),
  archived: z.boolean(),
});
export type ArchiveItemListEntryInput = z.input<typeof archiveItemListEntrySchema>;
