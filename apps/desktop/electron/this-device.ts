import { eq } from "drizzle-orm";
import { devices, thisDevice, type DbClient, type Device } from "@business-suite/db";
import { createDevice, withTransaction } from "@business-suite/core";

/** Which of the business's devices this install is (null before setup). */
export async function getThisDevice(db: DbClient): Promise<Device | null> {
  const [row] = await db
    .select({ device: devices })
    .from(thisDevice)
    .innerJoin(devices, eq(devices.id, thisDevice.deviceId))
    .limit(1);
  return row?.device ?? null;
}

/** Registers this install as a new device of the business (at setup: till "A"). */
export async function registerThisDevice(db: DbClient, businessId: string): Promise<Device> {
  return withTransaction(db, async (tx) => {
    const device = await createDevice(tx, { businessId });
    await tx.insert(thisDevice).values({ deviceId: device.id });
    return device;
  });
}
