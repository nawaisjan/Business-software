import { eq } from "drizzle-orm";
import { businesses, branches, warehouses, accounts, type DbClient, type Business } from "@business-suite/db";

/** The resolved business context every other IPC handler needs — null until onboarding completes. */
export interface AppContext {
  business: Business;
  branchId: string;
  warehouseId: string;
  cashAccountId: string;
}

/** Returns null if onboarding hasn't been completed yet — the renderer uses this to decide whether to show the wizard. */
export async function getOnboardingStatus(db: DbClient): Promise<AppContext | null> {
  const [business] = await db.select().from(businesses).limit(1);
  if (!business) return null;

  const [branch] = await db.select().from(branches).where(eq(branches.businessId, business.id)).limit(1);
  const [warehouse] = await db.select().from(warehouses).where(eq(warehouses.businessId, business.id)).limit(1);
  const [cashAccount] = await db.select().from(accounts).where(eq(accounts.businessId, business.id)).limit(1);

  if (!branch || !warehouse || !cashAccount) return null;

  return { business, branchId: branch.id, warehouseId: warehouse.id, cashAccountId: cashAccount.id };
}
