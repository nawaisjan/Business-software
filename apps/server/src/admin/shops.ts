import { and, asc, count, desc, eq, gt, inArray, isNotNull, isNull, like, max, or, sql, type SQL } from "drizzle-orm";
import { branches, businesses, devices, users } from "@business-suite/db/schema-mysql";
import {
  adminActivity,
  adminSettings,
  deviceTokens,
  ownerLogins,
  shopAccounts,
  shopNotes,
  syncCleanups,
  syncDevices,
  type Admin,
} from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import {
  SHOP_STATUSES,
  type ActivityRow,
  type AdminHome,
  type ComputerListRow,
  type ComputerRow,
  type OldHistory,
  type Page,
  type ShopDetail,
  type ShopRow,
  type ShopStatus,
} from "@business-suite/api/admin";
import { addDays, dayOf } from "../shops/days";
import { lastDaySql, readSettings, settingsRow, statusSql, worksUntil } from "../shops/standing";
import { recordActivity } from "./activity";
import { AdminError } from "./auth";
import { listShopPayments } from "./payments";
import { assertSeen, contains, lastOnlineSql, lockAccount, pageOf, selectShops, toShopRow } from "./shop-rows";

/**
 * What the panel knows about shops: their name, owner, branches, computers and account with us.
 * It never reads a shop's sales, stock, khata, customers or suppliers.
 */

/** A shop not seen online for this long needs a call. */
const QUIET_DAYS = 7;
const TRIAL_ENDING_DAYS = 3;
const DAY_MS = 24 * 60 * 60_000;

/** A shop's name, its owner's name or login. Phones are stored as 92300…, and typed as 0300…. */
function matching(search: string | undefined): SQL | undefined {
  const text = search?.trim();
  if (!text) return undefined;
  const digits = text.replace(/\D/g, "").replace(/^(0092|92|0)/, "");
  return or(
    like(businesses.name, contains(text)),
    like(users.name, contains(text)),
    like(ownerLogins.email, contains(text.toLowerCase())),
    digits.length >= 3 && /^[\d\s+()-]+$/.test(text) ? like(ownerLogins.phone, contains(digits)) : undefined,
  );
}

async function countByStatus(db: MysqlDbClient, today: string): Promise<Record<ShopStatus, number>> {
  const status = statusSql(today).as("status");
  const rows = await db
    .select({ status, n: count() })
    .from(businesses)
    .leftJoin(shopAccounts, eq(shopAccounts.businessId, businesses.id))
    .leftJoin(adminSettings, settingsRow)
    .groupBy(sql`status`);
  return Object.fromEntries(SHOP_STATUSES.map((s) => [s, rows.find((r) => r.status === s)?.n ?? 0])) as Record<
    ShopStatus,
    number
  >;
}

export async function listShops(
  db: MysqlDbClient,
  input: { status?: ShopStatus; search?: string; page: number },
): Promise<Page<ShopRow> & { counts: Record<ShopStatus, number> }> {
  const today = dayOf(Date.now());
  const where = and(input.status && eq(statusSql(today), input.status), matching(input.search));
  const { limit, offset } = pageOf(input.page);
  const [rows, [found], counts] = await Promise.all([
    selectShops(db, today).where(where).orderBy(desc(businesses.createdAt), asc(businesses.id)).limit(limit).offset(offset),
    db
      .select({ n: count() })
      .from(businesses)
      .leftJoin(ownerLogins, eq(ownerLogins.businessId, businesses.id))
      .leftJoin(users, eq(users.id, ownerLogins.userId))
      .leftJoin(shopAccounts, eq(shopAccounts.businessId, businesses.id))
      .leftJoin(adminSettings, settingsRow)
      .where(where),
    countByStatus(db, today),
  ]);
  return { rows: rows.map((row) => toShopRow(row, today)), total: found!.n, counts };
}

const computerColumns = {
  id: devices.id,
  code: devices.code,
  name: devices.name,
  branchName: branches.name,
  lastOnlineAt: sql<number | null>`MAX(${deviceTokens.lastUsedAt})`,
  // The newest token says which app is on it now.
  appVersion: sql<
    string | null
  >`SUBSTRING_INDEX(GROUP_CONCAT(${deviceTokens.appVersion} ORDER BY ${deviceTokens.createdAt} DESC SEPARATOR ' '), ' ', 1)`,
  live: sql<number>`SUM(${deviceTokens.revokedAt} IS NULL)`,
  browser: sql<number>`MAX(${deviceTokens.browser})`,
  syncProblem: sql<string | null>`MAX(${syncDevices.problem})`,
  syncProblemAt: sql<number | null>`MAX(${syncDevices.problemAt})`,
};

const toComputer = <T extends { live: number; browser: number }>({ live, browser, ...row }: T) => ({
  ...row,
  removed: !Number(live),
  browser: !!Number(browser),
});

async function shopComputers(db: MysqlDbClient, shopId: string): Promise<ComputerRow[]> {
  const rows = await db
    .select(computerColumns)
    .from(devices)
    .innerJoin(deviceTokens, eq(deviceTokens.deviceId, devices.id))
    .leftJoin(branches, eq(branches.id, devices.branchId))
    .leftJoin(syncDevices, eq(syncDevices.deviceId, devices.id))
    .where(eq(devices.businessId, shopId))
    .groupBy(devices.id)
    .orderBy(asc(devices.createdAt), asc(devices.code));
  return rows.map(toComputer);
}

/** "0.10.1" is newer than "0.9.4": compared number by number. */
const versionKey = (version: string) => version.split(".").map((part) => Number.parseInt(part, 10) || 0);
export function isOlder(version: string, than: string): boolean {
  const [a, b] = [versionKey(version), versionKey(than)];
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  return false;
}

/** Installed tills of every shop (browsers are left out), last seen first; `newest`: the newest app version seen. */
export async function listComputers(
  db: MysqlDbClient,
  input: { search?: string; oldOnly?: boolean; page: number },
): Promise<Page<ComputerListRow> & { newest: string | null }> {
  const live = and(isNull(deviceTokens.revokedAt), eq(deviceTokens.browser, false));
  const versions = (
    await db
      .selectDistinct({ version: deviceTokens.appVersion })
      .from(deviceTokens)
      .where(and(live, isNotNull(deviceTokens.appVersion)))
  ).map((r) => r.version!);
  const newest = versions.reduce<string | null>((best, v) => (best && !isOlder(best, v) ? best : v), null);
  const oldVersions = versions.filter((v) => newest && isOlder(v, newest));

  const text = input.search?.trim();
  // A till that never said its version runs an app from before it could: old, once anyone has a newer one.
  const old = or(isNull(deviceTokens.appVersion), oldVersions.length ? inArray(deviceTokens.appVersion, oldVersions) : undefined);
  const where = and(
    live,
    text ? or(like(businesses.name, contains(text)), like(devices.name, contains(text))) : undefined,
    input.oldOnly ? (newest ? old : sql`FALSE`) : undefined,
  );
  const { limit, offset } = pageOf(input.page);
  const [rows, [found]] = await Promise.all([
    db
      .select({ ...computerColumns, shopId: businesses.id, shopName: businesses.name })
      .from(deviceTokens)
      .innerJoin(devices, eq(devices.id, deviceTokens.deviceId))
      .innerJoin(businesses, eq(businesses.id, deviceTokens.businessId))
      .leftJoin(branches, eq(branches.id, devices.branchId))
      .leftJoin(syncDevices, eq(syncDevices.deviceId, devices.id))
      .where(where)
      .groupBy(devices.id)
      .orderBy(sql`MAX(${deviceTokens.lastUsedAt}) DESC`, asc(devices.id))
      .limit(limit)
      .offset(offset),
    db
      .select({ n: sql<number>`COUNT(DISTINCT ${devices.id})` })
      .from(deviceTokens)
      .innerJoin(devices, eq(devices.id, deviceTokens.deviceId))
      .innerJoin(businesses, eq(businesses.id, deviceTokens.businessId))
      .where(where),
  ]);
  return {
    rows: rows.map((row) => ({
      ...toComputer(row),
      oldVersion: !!newest && (!row.appVersion || isOlder(row.appVersion, newest)),
    })),
    total: found!.n,
    newest,
  };
}

/** What the daily count found (packages/sync/src/history.ts), and the ten shops with the most. */
export async function readOldHistory(db: MysqlDbClient): Promise<OldHistory> {
  const { rowCount: rows, byteCount: bytes, checkedAt } = syncCleanups;
  const [[total], shops] = await Promise.all([
    db
      .select({
        rows: sql`COALESCE(SUM(${rows}), 0)`.mapWith(Number),
        bytes: sql`COALESCE(SUM(${bytes}), 0)`.mapWith(Number),
        checkedAt: max(checkedAt),
      })
      .from(syncCleanups),
    db
      .select({ id: businesses.id, name: businesses.name, rows, bytes })
      .from(syncCleanups)
      .innerJoin(businesses, eq(businesses.id, syncCleanups.businessId))
      .where(gt(rows, 0))
      .orderBy(desc(bytes), asc(businesses.id))
      .limit(10),
  ]);
  return { ...total!, shops };
}

export async function listActivity(
  db: MysqlDbClient,
  options: { shopId?: string; limit: number; offset?: number },
): Promise<ActivityRow[]> {
  return db
    .select({
      id: adminActivity.id,
      at: adminActivity.at,
      adminName: adminActivity.adminName,
      summary: adminActivity.summary,
      shopId: adminActivity.businessId,
      shopName: businesses.name,
    })
    .from(adminActivity)
    .leftJoin(businesses, eq(businesses.id, adminActivity.businessId))
    .where(options.shopId ? eq(adminActivity.businessId, options.shopId) : undefined)
    .orderBy(desc(adminActivity.at), asc(adminActivity.id))
    .limit(options.limit)
    .offset(options.offset ?? 0);
}

/** One shop's page. */
export async function getShop(db: MysqlDbClient, shopId: string): Promise<ShopDetail> {
  const today = dayOf(Date.now());
  const [[row], [account], settings, computers, payments, notes, activity, [branchCount]] = await Promise.all([
    selectShops(db, today).where(eq(businesses.id, shopId)).limit(1),
    db.select().from(shopAccounts).where(eq(shopAccounts.businessId, shopId)).limit(1),
    readSettings(db),
    shopComputers(db, shopId),
    listShopPayments(db, shopId),
    db
      .select({ id: shopNotes.id, text: shopNotes.text, adminName: shopNotes.adminName, createdAt: shopNotes.createdAt })
      .from(shopNotes)
      .where(eq(shopNotes.businessId, shopId))
      .orderBy(desc(shopNotes.createdAt), asc(shopNotes.id))
      .limit(50),
    listActivity(db, { shopId, limit: 50 }),
    db
      .select({ n: count() })
      .from(branches)
      .where(and(eq(branches.businessId, shopId), isNull(branches.archivedAt))),
  ]);
  if (!row) throw new AdminError("This shop wasn't found.");
  return {
    ...toShopRow(row, today),
    worksUntil: worksUntil(row.status, row.lastDay, settings),
    stoppedByHand: account?.stoppedAt != null,
    stopReason: account?.stopReason ?? null,
    monthlyPrice: row.monthlyPrice,
    ownPrice: account?.monthlyPrice != null,
    branches: branchCount!.n,
    computers,
    payments,
    notes,
    activity,
  };
}

/** What needs a call today: late first, then trials about to end, then shops that went quiet. */
export async function getHome(db: MysqlDbClient): Promise<AdminHome> {
  const now = Date.now();
  const today = dayOf(now);
  const status = statusSql(today);
  const trialEnding = and(eq(status, "trial"), sql`${lastDaySql} <= ${addDays(today, TRIAL_ENDING_DAYS)}`);
  const quietSince = now - QUIET_DAYS * DAY_MS;
  // Not seen for a week; a shop that never came online counts from the day it joined.
  const quiet = and(
    inArray(status, ["trial", "active"]),
    sql`COALESCE(${lastOnlineSql}, ${businesses.createdAt}) < ${quietSince}`,
  );
  const few = (where: SQL | undefined, order: SQL) =>
    selectShops(db, today).where(where).orderBy(order, asc(businesses.id)).limit(10);
  const [counts, late, ending, gone, newest, [joined]] = await Promise.all([
    countByStatus(db, today),
    few(eq(status, "late"), sql`${lastDaySql}`),
    few(trialEnding, sql`${lastDaySql}`),
    few(quiet, sql`COALESCE(${lastOnlineSql}, ${businesses.createdAt}) DESC`),
    selectShops(db, today).orderBy(desc(businesses.createdAt), asc(businesses.id)).limit(5),
    db
      .select({ n: count() })
      .from(businesses)
      .where(sql`${businesses.createdAt} >= ${now - 30 * DAY_MS}`),
  ]);
  const shown = new Set<string>();
  const attention = (
    [
      ["late", late],
      ["trialEnding", ending],
      ["quiet", gone],
    ] as const
  ).flatMap(([why, rows]) =>
    rows.flatMap((row) => {
      if (shown.has(row.id)) return [];
      shown.add(row.id);
      return [{ ...toShopRow(row, today), why }];
    }),
  );
  return { counts, joinedThisMonth: joined!.n, attention, newest: newest.map((row) => toShopRow(row, today)) };
}

export async function stopShop(tx: MysqlDbClient, admin: Admin, shopId: string, reason: string): Promise<void> {
  const { shop, account } = await lockAccount(tx, shopId);
  if (account.stoppedAt != null) throw new AdminError("This shop is already stopped.");
  await tx.update(shopAccounts).set({ stoppedAt: Date.now(), stopReason: reason }).where(eq(shopAccounts.businessId, shopId));
  await recordActivity(tx, { admin, action: "shop.stop", businessId: shopId, summary: `Stopped ${shop.name}: ${reason}` });
}

export async function startShop(tx: MysqlDbClient, admin: Admin, shopId: string): Promise<void> {
  const { shop, account } = await lockAccount(tx, shopId);
  if (account.stoppedAt == null) throw new AdminError("This shop isn't stopped by hand. Record a payment or give more days.");
  await tx.update(shopAccounts).set({ stoppedAt: null, stopReason: null }).where(eq(shopAccounts.businessId, shopId));
  await recordActivity(tx, { admin, action: "shop.start", businessId: shopId, summary: `Started ${shop.name} again` });
}

/** More days: after the last day, or from today when that has passed. */
export async function giveDays(
  tx: MysqlDbClient,
  admin: Admin,
  input: { shopId: string; seenLastDay: string | null; days: number },
): Promise<void> {
  const { shop, account, lastDay } = await lockAccount(tx, input.shopId);
  assertSeen(lastDay, input.seenLastDay);
  if (!lastDay) throw new AdminError("This shop has no end day, so it doesn't need more days.");
  if (account.stoppedAt != null) throw new AdminError("This shop is stopped. Start it again first.");
  const yesterday = addDays(dayOf(Date.now()), -1);
  const newLastDay = addDays(lastDay > yesterday ? lastDay : yesterday, input.days);
  await tx
    .update(shopAccounts)
    .set(account.paidUntil ? { paidUntil: newLastDay } : { trialEndsOn: newLastDay })
    .where(eq(shopAccounts.businessId, input.shopId));
  const days = input.days === 1 ? "1 more day" : `${input.days} more days`;
  await recordActivity(tx, {
    admin,
    action: "shop.giveDays",
    businessId: input.shopId,
    summary: `Gave ${shop.name} ${days}, until ${newLastDay}`,
  });
}
