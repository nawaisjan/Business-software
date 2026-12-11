import { and, asc, eq, isNull } from "drizzle-orm";
import { branches, devices, type Device } from "@business-suite/db";
import { withTransaction, insertRow, type Db } from "../lib/db";

/** The n-th device code (0 → "A", 25 → "Z", 26 → "AA", …), like spreadsheet columns. */
export function deviceCode(index: number): string {
  let code = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) code = String.fromCharCode(65 + ((n - 1) % 26)) + code;
  return code;
}

/**
 * Registers a device (a till; later a phone or browser) for the business with the first free
 * code, which prefixes its document numbers (plans/research/sync-ready-data.md). It sells for
 * `branchId` (an open branch of the business), else the main branch (plans/research/branches.md).
 */
export async function createDevice(db: Db, input: { businessId: string; name?: string; branchId?: string }): Promise<Device> {
  return withTransaction(db, async (tx) => {
    const open = await tx
      .select({ id: branches.id })
      .from(branches)
      .where(and(eq(branches.businessId, input.businessId), isNull(branches.archivedAt)))
      .orderBy(asc(branches.createdAt), asc(branches.id));
    const branch = input.branchId ? open.find((b) => b.id === input.branchId) : open[0];
    if (input.branchId && !branch) throw new Error("That branch is closed or doesn't exist.");
    const taken = new Set((await tx.select({ code: devices.code }).from(devices).where(eq(devices.businessId, input.businessId))).map((d) => d.code));
    let index = 0;
    while (taken.has(deviceCode(index))) index++;
    const code = deviceCode(index);
    return insertRow(tx, devices, { businessId: input.businessId, code, name: input.name?.trim() || `Till ${code}`, branchId: branch?.id ?? null });
  });
}
