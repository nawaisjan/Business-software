import { eq, sql, type SQL } from "drizzle-orm";
import { businesses } from "@business-suite/db/schema-mysql";
import { adminSettings, shopAccounts } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import type { AdminSettings, ShopStatus } from "@business-suite/api/admin";
import type { ShopStanding } from "@business-suite/api";
import { addDays, dayOf, daysBetween } from "./days";

/**
 * Where a shop stands with us (plans/Admin panel plan.md). The status comes from its dates each
 * time it is read, so nothing has to run at midnight, and the panel and the check on every call
 * share this one rule:
 * - stopped by hand → stopped
 * - no end day (also: no account row) or not past it → trial, or active once it has paid
 * - past it → late; after the warning days → stopped, if "stop by itself" is on
 */

/** Used until someone saves the settings. */
export const DEFAULT_SETTINGS = { trialDays: 14, warningDays: 7, autoStop: false, monthlyPrice: 0, howToPay: "", whatsApp: "" };
const SETTINGS_ID = 1;

/** Joins the one settings row (it may not exist yet). */
export const settingsRow = eq(adminSettings.id, SETTINGS_ID);
const warningDays = sql`COALESCE(${adminSettings.warningDays}, ${DEFAULT_SETTINGS.warningDays})`;

/** The last day of the trial or the paid time. */
export const lastDaySql = sql<string | null>`COALESCE(${shopAccounts.paidUntil}, ${shopAccounts.trialEndsOn})`;
/** What the shop pays per month (paisa). */
export const monthlyPriceSql = sql<number>`COALESCE(${shopAccounts.monthlyPrice}, ${adminSettings.monthlyPrice}, 0)`;

/** For queries that join `shopAccounts` and `adminSettings` (left, both). */
export const statusSql = (today: string): SQL<ShopStatus> => sql<ShopStatus>`CASE
  WHEN ${shopAccounts.stoppedAt} IS NOT NULL THEN 'stopped'
  WHEN ${lastDaySql} IS NULL OR ${lastDaySql} >= ${today}
    THEN IF(${shopAccounts.paidUntil} IS NULL AND ${shopAccounts.trialEndsOn} IS NOT NULL, 'trial', 'active')
  WHEN ${adminSettings.autoStop} = 1 AND DATEDIFF(${today}, ${lastDaySql}) > ${warningDays} THEN 'stopped'
  ELSE 'late' END`;

export async function readStanding(db: MysqlDbClient, businessId: string, now = Date.now()): Promise<ShopStanding> {
  const today = dayOf(now);
  const [row] = await db
    .select({
      shopName: businesses.name,
      status: statusSql(today),
      lastDay: lastDaySql,
      monthlyPrice: monthlyPriceSql,
      settings: adminSettings,
    })
    .from(businesses)
    .leftJoin(shopAccounts, eq(shopAccounts.businessId, businesses.id))
    .leftJoin(adminSettings, settingsRow)
    .where(eq(businesses.id, businessId))
    .limit(1);
  const settings = row?.settings ?? DEFAULT_SETTINGS;
  return {
    shopName: row?.shopName ?? "",
    status: row?.status ?? "active",
    lastDay: row?.lastDay ?? null,
    daysLeft: row?.lastDay ? daysBetween(today, row.lastDay) : null,
    worksUntil: row ? worksUntil(row.status, row.lastDay, settings) : null,
    monthlyPrice: row?.monthlyPrice ?? 0,
    howToPay: settings.howToPay,
    whatsApp: settings.whatsApp,
  };
}

/** The last day a late shop still works online; null when it isn't late or nothing stops by itself. */
export const worksUntil = (
  status: ShopStatus,
  lastDay: string | null,
  settings: { autoStop: boolean; warningDays: number },
): string | null => (status === "late" && settings.autoStop && lastDay ? addDays(lastDay, settings.warningDays) : null);

/** Just whether the shop is stopped: asked on every call, so one small query. */
export async function isStopped(db: MysqlDbClient, businessId: string, now = Date.now()): Promise<boolean> {
  const [row] = await db
    .select({ status: statusSql(dayOf(now)) })
    .from(shopAccounts)
    .leftJoin(adminSettings, settingsRow)
    .where(eq(shopAccounts.businessId, businessId))
    .limit(1);
  return row?.status === "stopped";
}

/** Everyone's settings; money in paisa. */
export async function readSettings(db: MysqlDbClient): Promise<AdminSettings> {
  const [row] = await db.select().from(adminSettings).where(settingsRow).limit(1);
  const { id: _id, ...settings } = { id: SETTINGS_ID, ...(row ?? DEFAULT_SETTINGS) };
  return settings;
}

export async function saveSettings(db: MysqlDbClient, settings: AdminSettings): Promise<void> {
  await db
    .insert(adminSettings)
    .values({ id: SETTINGS_ID, ...settings })
    .onDuplicateKeyUpdate({ set: settings });
}

/** A new shop's account, in the transaction that creates the shop: it starts on trial. */
export async function openTrial(tx: MysqlDbClient, businessId: string, now = Date.now()): Promise<void> {
  const { trialDays } = await readSettings(tx);
  // "14 days" counts today: the last day is the 13th from now.
  await tx.insert(shopAccounts).values({ businessId, trialEndsOn: addDays(dayOf(now), trialDays - 1) });
}
