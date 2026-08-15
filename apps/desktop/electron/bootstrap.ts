import { eq } from "drizzle-orm";
import { businesses, branches, warehouses, accounts, type DbClient, type Business } from "@business-suite/db";

export interface AppContext {
  business: Business;
  branchId: string;
  warehouseId: string;
  cashAccountId: string;
}

/**
 * Placeholder until the real 4-step onboarding wizard (project brief §4.1) is built —
 * ensures the app always has a business/branch/warehouse/cash-account to work against
 * instead of showing an empty, broken dashboard on first run. Replace this with the
 * wizard's "create business" step; nothing downstream needs to change when that happens
 * since it produces the exact same rows.
 */
export async function getOrCreateAppContext(db: DbClient): Promise<AppContext> {
  const [existing] = await db.select().from(businesses).limit(1);

  if (existing) {
    const [branch] = await db.select().from(branches).where(eq(branches.businessId, existing.id)).limit(1);
    const [warehouse] = await db
      .select()
      .from(warehouses)
      .where(eq(warehouses.businessId, existing.id))
      .limit(1);
    const [cashAccount] = await db
      .select()
      .from(accounts)
      .where(eq(accounts.businessId, existing.id))
      .limit(1);

    if (branch && warehouse && cashAccount) {
      return { business: existing, branchId: branch.id, warehouseId: warehouse.id, cashAccountId: cashAccount.id };
    }
  }

  const business =
    existing ??
    (
      await db
        .insert(businesses)
        .values({ name: "My Business", businessType: "retail", language: "en", currency: "PKR" })
        .returning()
    )[0];

  if (!business) throw new Error("Failed to bootstrap business");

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
