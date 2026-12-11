import { eq, asc, and, isNull, type AnyColumn } from "drizzle-orm";
import {
  businesses,
  branches,
  warehouses,
  accounts,
  devices,
  type DbClient,
  type Business,
  type Branch,
} from "@business-suite/db";

/** The business as the app uses it everywhere — without the logo bytes (fetched only for printing). */
export type BusinessProfile = Omit<Business, "logo" | "paymentQr"> & { hasLogo: boolean; hasPaymentQr: boolean };

/** The branch a session works at, as bills and screens show it. */
export interface BranchProfile {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
}

/**
 * The resolved business context every other handler needs — null until onboarding completes.
 * The branch, its shop (where the tills sell from) and its cash drawer come from the device
 * (plans/research/branches.md). `branchCount` = open branches: with one, nothing about branches is shown.
 */
export interface AppContext {
  business: BusinessProfile;
  branch: BranchProfile;
  branchCount: number;
  /** The device this context is for (null before it is known). */
  deviceId: string | null;
  branchId: string;
  warehouseId: string;
  cashAccountId: string;
}

export function toBusinessProfile(business: Business): BusinessProfile {
  // Pictures are fetched on their own (getBusinessImage), never carried in the session.
  const { logo, paymentQr, ...rest } = business;
  return { ...rest, hasLogo: logo != null, hasPaymentQr: paymentQr != null };
}

export function toAppContext(
  business: Business,
  where: { branch: Branch; branchCount: number; warehouseId: string; cashAccountId: string; deviceId?: string | null },
): AppContext {
  const { id, name, address, phone } = where.branch;
  return {
    business: toBusinessProfile(business),
    branch: { id, name, address, phone },
    branchCount: where.branchCount,
    deviceId: where.deviceId ?? null,
    branchId: id,
    warehouseId: where.warehouseId,
    cashAccountId: where.cashAccountId,
  };
}

/**
 * The desktop's business (an install holds one): null until onboarding completes — the renderer
 * uses this to decide whether to show the wizard. `deviceId`: this till, whose branch the session works at.
 */
export async function getOnboardingStatus(db: DbClient, deviceId?: string | null): Promise<AppContext | null> {
  // Always the oldest, never "whichever row comes first": with UUID keys that order isn't stable.
  const [business] = await db
    .select({ id: businesses.id })
    .from(businesses)
    .orderBy(asc(businesses.createdAt), asc(businesses.id))
    .limit(1);
  return business ? getBusinessContext(db, business.id, deviceId) : null;
}

const oldestFirst = <T extends { createdAt: AnyColumn; id: AnyColumn }>(t: T) => [asc(t.createdAt), asc(t.id)];

/**
 * One business's context for a device (the server resolves the device from the request); null if it
 * isn't set up. The device's branch, else the main (oldest open) branch — a device without a branch
 * only exists before its branch is chosen. `branchId` overrides the device's: a browser works at the
 * branch of whoever is logged in there.
 */
export async function getBusinessContext(
  db: DbClient,
  businessId: string,
  deviceId?: string | null,
  branchId?: string | null,
): Promise<AppContext | null> {
  const [business] = await db.select().from(businesses).where(eq(businesses.id, businessId)).limit(1);
  if (!business) return null;

  const open = await db
    .select()
    .from(branches)
    .where(and(eq(branches.businessId, businessId), isNull(branches.archivedAt)))
    .orderBy(...oldestFirst(branches));
  const [device] = deviceId
    ? await db
        .select({ branchId: devices.branchId })
        .from(devices)
        .where(and(eq(devices.id, deviceId), eq(devices.businessId, businessId)))
        .limit(1)
    : [];
  const branch = open.find((b) => b.id === (branchId ?? device?.branchId)) ?? open[0];
  if (!branch) return null;

  // The branch's shop; an older install may only have a godown.
  const places = await db
    .select({ id: warehouses.id, kind: warehouses.kind })
    .from(warehouses)
    .where(and(eq(warehouses.branchId, branch.id), isNull(warehouses.archivedAt)))
    .orderBy(...oldestFirst(warehouses));
  const warehouse = places.find((w) => w.kind === "shop") ?? places[0];
  const cash = await db
    .select({ id: accounts.id, branchId: accounts.branchId })
    .from(accounts)
    .where(and(eq(accounts.businessId, businessId), eq(accounts.type, "cash"), isNull(accounts.archivedAt)))
    .orderBy(...oldestFirst(accounts));
  const cashAccount = cash.find((a) => a.branchId === branch.id) ?? cash[0];

  if (!warehouse || !cashAccount) return null;
  return toAppContext(business, {
    branch,
    branchCount: open.length,
    warehouseId: warehouse.id,
    cashAccountId: cashAccount.id,
    deviceId: device ? deviceId : null,
  });
}
