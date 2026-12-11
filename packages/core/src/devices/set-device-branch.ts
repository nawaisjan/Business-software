import { and, eq } from "drizzle-orm";
import { devices, type Device } from "@business-suite/db";
import { updateRow, withTransaction, type Db } from "../lib/db";
import { findBranch, openShiftOn } from "../branches/branches";
import { setDeviceBranchSchema, type SetDeviceBranchInput } from "../validation/branch.schema";

/**
 * Moves a till (or browser) to another branch: from then on it sells from that branch's shop into
 * its cash drawer (plans/research/branches.md). Refused mid-shift, so a shift's cash stays in one drawer.
 */
export async function setDeviceBranch(db: Db, businessId: string, rawInput: SetDeviceBranchInput): Promise<Device> {
  const input = setDeviceBranchSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const [device] = await tx
      .select()
      .from(devices)
      .where(and(eq(devices.id, input.deviceId), eq(devices.businessId, businessId)))
      .limit(1);
    if (!device) throw new Error("That till doesn't exist.");
    const branch = await findBranch(tx, businessId, input.branchId, { open: true });
    if (device.branchId === branch.id) return device;
    if (await openShiftOn(tx, businessId, device.code)) {
      throw new Error(`${device.name} has an open shift. Close the shift before moving it to ${branch.name}.`);
    }
    return updateRow(tx, devices, device.id, { branchId: branch.id });
  });
}
