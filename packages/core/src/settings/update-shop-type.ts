import { eq } from "drizzle-orm";
import { businesses, categories, units, type DbClient } from "@business-suite/db";
import { blankToNull } from "../lib/image";
import { updateRow, withTransaction } from "../lib/db";
import { BUSINESS_PRESETS } from "../onboarding/business-presets";
import { toBusinessProfile, type BusinessProfile } from "../onboarding/get-onboarding-status";
import { updateShopTypeSchema, type UpdateShopTypeInput } from "../validation/onboarding.schema";
import { suggestUnitDecimals } from "../inventory/unit-decimals";

export interface UpdateShopTypeResult {
  business: BusinessProfile;
  /** The usual categories and units that were added (only names the shop didn't have). */
  added: { categories: string[]; units: string[] };
}

/** Names the shop doesn't have yet, compared without case or extra spaces (archived ones count as had). */
function missing(wanted: string[], had: { name: string }[]): string[] {
  const key = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
  const seen = new Set(had.map((r) => key(r.name)));
  return wanted.filter((name) => !seen.has(key(name)));
}

/**
 * Settings → Profile → Shop type (plans/research/shop-types.md). Changes only the type: no switch,
 * item or list changes, unless the owner also asks for the type's usual categories and units, which
 * are added (never renamed or removed) in the same transaction.
 */
export async function updateShopType(
  db: DbClient,
  businessId: string,
  rawInput: UpdateShopTypeInput,
): Promise<UpdateShopTypeResult> {
  const input = updateShopTypeSchema.parse(rawInput);
  const preset = BUSINESS_PRESETS[input.businessType];
  return withTransaction(db, async (tx) => {
    const business = await updateRow(tx, businesses, businessId, {
      businessType: input.businessType,
      businessTypeOther: input.businessType === "other" ? blankToNull(input.businessTypeOther) : null,
    });
    if (!business) throw new Error("Business not found");
    const added = { categories: [] as string[], units: [] as string[] };
    if (input.addUsualLists) {
      const hadCategories = await tx
        .select({ name: categories.name })
        .from(categories)
        .where(eq(categories.businessId, businessId));
      const hadUnits = await tx.select({ name: units.name }).from(units).where(eq(units.businessId, businessId));
      added.categories = missing(preset.categories, hadCategories);
      added.units = missing(preset.units, hadUnits);
      if (added.categories.length) await tx.insert(categories).values(added.categories.map((name) => ({ businessId, name })));
      if (added.units.length)
        await tx.insert(units).values(added.units.map((name) => ({ businessId, name, decimals: suggestUnitDecimals(name) })));
    }
    return { business: toBusinessProfile(business), added };
  });
}
