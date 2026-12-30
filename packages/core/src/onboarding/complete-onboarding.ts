import { businesses, branches, warehouses, accounts, categories, units, users, type DbClient } from "@business-suite/db";
import { completeOnboardingSchema, type CompleteOnboardingInput } from "../validation/onboarding.schema";
import { hashPin } from "../users/pin-hash";
import { toSafeUser, type SafeUser } from "../users/types";
import { blankToNull, decodeImage } from "../lib/image";
import { BUSINESS_PRESETS } from "./business-presets";
import { toAppContext, type AppContext } from "./get-onboarding-status";
import { withTransaction, insertRow } from "../lib/db";
import { suggestUnitDecimals } from "../inventory/unit-decimals";

export interface CompleteOnboardingResult {
  context: AppContext;
  /** Starts without a recovery code: Home and the bell ask the owner to make one (keeps setup short). */
  owner: SafeUser;
}

/**
 * Sets up a new shop from the onboarding answers in ONE transaction: the business (with its
 * optional details and logo), its first branch, warehouse and cash account, the shop type's
 * starting categories and units, and the owner with their PIN. Either all of it exists
 * afterwards or none of it does — a failure can never leave a half-created shop.
 */
export async function completeOnboarding(db: DbClient, rawInput: CompleteOnboardingInput): Promise<CompleteOnboardingResult> {
  const input = completeOnboardingSchema.parse(rawInput);
  // Done before the transaction: hashing is slow, and a bad logo should fail before any write.
  const logo = input.logo ? decodeImage(input.logo) : null;
  const pinHash = await hashPin(input.owner.pin);
  const preset = BUSINESS_PRESETS[input.businessType];

  return withTransaction(db, async (tx) => {
    const business = await insertRow(tx, businesses, {
      name: input.businessName,
      businessType: input.businessType,
      businessTypeOther: input.businessType === "other" ? blankToNull(input.businessTypeOther) : null,
      language: input.language,
      currency: "PKR",
      phone: blankToNull(input.phone),
      address: blankToNull(input.address),
      ntn: blankToNull(input.ntn),
      logo,
    });
    const businessId = business.id;

    const branch = await insertRow(tx, branches, { businessId, name: "Main Branch" });
    const warehouse = await insertRow(tx, warehouses, { businessId, branchId: branch.id, name: "Shop", kind: "shop" });
    const cashAccount = await insertRow(tx, accounts, { businessId, branchId: branch.id, name: "Cash In Hand", type: "cash" });

    if (preset.categories.length > 0) {
      await tx.insert(categories).values(preset.categories.map((name) => ({ businessId, name })));
    }
    if (preset.units.length > 0) {
      await tx.insert(units).values(preset.units.map((name) => ({ businessId, name, decimals: suggestUnitDecimals(name) })));
    }

    const owner = await insertRow(tx, users, { businessId, name: input.owner.name, role: "owner", pinHash });

    return {
      context: toAppContext(business, { branch, branchCount: 1, warehouseId: warehouse.id, cashAccountId: cashAccount.id }),
      owner: toSafeUser(owner),
    };
  });
}
