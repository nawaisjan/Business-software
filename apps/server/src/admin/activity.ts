import { adminActivity } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";

/** Notes what someone in our team did. In the same transaction as the change, so neither exists without the other. */
export async function recordActivity(
  tx: MysqlDbClient,
  entry: { admin: { id: string; name: string }; action: string; summary: string; businessId?: string },
  at = Date.now(),
): Promise<void> {
  await tx.insert(adminActivity).values({
    at,
    adminId: entry.admin.id,
    adminName: entry.admin.name,
    action: entry.action,
    businessId: entry.businessId,
    summary: entry.summary.slice(0, 500),
  });
}
