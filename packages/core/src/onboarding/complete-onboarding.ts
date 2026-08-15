import { businesses, branches, warehouses, accounts, type DbClient } from "@business-suite/db";
import { completeOnboardingSchema, type CompleteOnboardingInput } from "../validation/onboarding.schema";
import type { AppContext } from "./get-onboarding-status";

/**
 * Creates the business + its first branch/warehouse/cash account from the wizard's
 * answers (project brief §4.1). Produces the exact same row shape the old
 * auto-bootstrap placeholder did — everything downstream (IPC handlers, screens)
 * only ever consumes the resulting AppContext, not how it was created.
 */
export async function completeOnboarding(db: DbClient, rawInput: CompleteOnboardingInput): Promise<AppContext> {
  const input = completeOnboardingSchema.parse(rawInput);

  const [business] = await db
    .insert(businesses)
    .values({
      name: input.businessName,
      businessType: input.businessType,
      language: input.language,
      currency: "PKR",
    })
    .returning();
  if (!business) throw new Error("Failed to create business");

  const [branch] = await db
    .insert(branches)
    .values({ businessId: business.id, name: "Main Branch" })
    .returning();
  const [warehouse] = await db
    .insert(warehouses)
    .values({ businessId: business.id, branchId: branch!.id, name: "Main Warehouse" })
    .returning();
  const [cashAccount] = await db
    .insert(accounts)
    .values({ businessId: business.id, branchId: branch!.id, name: "Cash In Hand", type: "cash" })
    .returning();

  return {
    business,
    branchId: branch!.id,
    warehouseId: warehouse!.id,
    cashAccountId: cashAccount!.id,
  };
}
