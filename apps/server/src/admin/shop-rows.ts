import { eq, sql } from "drizzle-orm";
import { businesses, users } from "@business-suite/db/schema-mysql";
import { adminSettings, ownerLogins, shopAccounts } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import { ADMIN_PAGE_SIZE, type ShopRow } from "@business-suite/api/admin";
import { daysBetween } from "../shops/days";
import { lastDaySql, monthlyPriceSql, settingsRow, statusSql } from "../shops/standing";
import { AdminError } from "./auth";

/** What every page of the panel starts from: the shops with their accounts, and one shop locked for a change. */

/** When any of its computers last reached us. */
export const lastOnlineSql = sql<
  number | null
>`(SELECT MAX(dt.last_used_at) FROM device_tokens dt WHERE dt.business_id = ${businesses.id})`;

/** Every shop with its account, ready for where/order/limit. */
export function selectShops(db: MysqlDbClient, today: string) {
  return db
    .select({
      id: businesses.id,
      name: businesses.name,
      createdAt: businesses.createdAt,
      ownerName: users.name,
      email: ownerLogins.email,
      phone: ownerLogins.phone,
      status: statusSql(today),
      paidUntil: shopAccounts.paidUntil,
      lastDay: lastDaySql,
      lastOnlineAt: lastOnlineSql,
      monthlyPrice: monthlyPriceSql,
    })
    .from(businesses)
    .leftJoin(ownerLogins, eq(ownerLogins.businessId, businesses.id))
    .leftJoin(users, eq(users.id, ownerLogins.userId))
    .leftJoin(shopAccounts, eq(shopAccounts.businessId, businesses.id))
    .leftJoin(adminSettings, settingsRow)
    .$dynamic();
}
type SelectedShop = Awaited<ReturnType<typeof selectShops>>[number];

export function toShopRow(row: SelectedShop, today: string): ShopRow {
  const { email, phone, paidUntil, monthlyPrice: _price, ...shop } = row;
  return {
    ...shop,
    hasPaid: paidUntil != null,
    login: phone ?? email,
    daysLeft: row.lastDay ? daysBetween(today, row.lastDay) : null,
  };
}

export const pageOf = (page: number) => ({ limit: ADMIN_PAGE_SIZE, offset: (page - 1) * ADMIN_PAGE_SIZE });
export const contains = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

/** The shop, or a refusal to show. */
export async function shopOrThrow(db: MysqlDbClient, shopId: string): Promise<{ id: string; name: string }> {
  const [shop] = await db
    .select({ id: businesses.id, name: businesses.name })
    .from(businesses)
    .where(eq(businesses.id, shopId))
    .limit(1);
  if (!shop) throw new AdminError("This shop wasn't found.");
  return shop;
}

/** The shop's account, locked until the transaction ends (made now for a shop from before the panel). */
export async function lockAccount(tx: MysqlDbClient, shopId: string) {
  const shop = await shopOrThrow(tx, shopId);
  // Takes the row's write lock straight away, so two changes at once wait for each other instead of clashing.
  await tx
    .insert(shopAccounts)
    .values({ businessId: shopId })
    .onDuplicateKeyUpdate({ set: { businessId: shopId } });
  const [account] = await tx.select().from(shopAccounts).where(eq(shopAccounts.businessId, shopId)).limit(1);
  return { shop, account: account!, lastDay: account!.paidUntil ?? account!.trialEndsOn };
}

/** Someone else changed the dates since this admin opened the page: look again, so nothing is counted twice. */
export function assertSeen(lastDay: string | null, seen: string | null): void {
  if (lastDay !== seen) throw new AdminError("Someone just changed this shop. Check it again, then try once more.", 409);
}
