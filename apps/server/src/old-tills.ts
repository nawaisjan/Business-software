import { and, eq, isNull } from "drizzle-orm";
import { devices } from "@business-suite/db/schema-mysql";
import { deviceTokens } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import { isOlder } from "./admin/shops";

/**
 * The names of a shop's installed tills (browsers left out) whose app is older than `version`. A till that
 * never said its version runs an app from before 0.8, so it is old too. A till removed by the owner doesn't count.
 */
export async function oldTills(db: MysqlDbClient, businessId: string, version: string): Promise<string[]> {
  const rows = await db
    .selectDistinct({ name: devices.name, version: deviceTokens.appVersion })
    .from(deviceTokens)
    .innerJoin(devices, eq(devices.id, deviceTokens.deviceId))
    .where(and(eq(deviceTokens.businessId, businessId), isNull(deviceTokens.revokedAt), eq(deviceTokens.browser, false)));
  const names = rows.filter((r) => !r.version || isOlder(r.version, version)).map((r) => r.name);
  return [...new Set(names)].sort();
}
