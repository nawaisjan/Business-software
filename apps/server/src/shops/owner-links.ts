import { and, eq, inArray, isNull } from "drizzle-orm";
import { businesses } from "@business-suite/db/schema-mysql";
import { authSessions, deviceTokens, ownerLogins, type Admin } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import { hashPassword, withTransaction, type Db } from "@business-suite/core";
import type { PasswordLink, ShopInvite } from "@business-suite/api";
import type { SendLink } from "@business-suite/api/admin";
import { recordActivity } from "../admin/activity";
import { AdminError } from "../admin/auth";
import { shopOrThrow } from "../admin/shop-rows";
import { audit, AuthError, loginOrThrow, loginWhere, passwordOrThrow } from "../auth";
import { createLink, findLink, useUpLink } from "../one-time-links";

/**
 * Links our team sends to shop owners: to choose a new password, or to start their shop with us.
 * The owner types the password themselves; our team never sees it.
 */

const LINK_OVER = "This link doesn't work any more. Ask us for a new one.";

export async function createPasswordLink(tx: MysqlDbClient, admin: Admin, webUrl: string, shopId: string): Promise<SendLink> {
  const shop = await shopOrThrow(tx, shopId);
  const [login] = await tx.select().from(ownerLogins).where(eq(ownerLogins.businessId, shopId)).limit(1);
  if (!login) throw new AdminError("This shop has no online login.");
  const { token, expiresAt } = await createLink(tx, "ownerPassword", { businessId: shopId });
  await recordActivity(tx, {
    admin,
    action: "shop.passwordLink",
    businessId: shopId,
    summary: `Made a new password link for ${shop.name}`,
  });
  return { url: `${webUrl}/#/new-password/${token}`, phone: login.phone, expiresAt };
}

const loginOf = async (db: MysqlDbClient, businessId: string) =>
  (
    await db
      .select({ login: ownerLogins, shopName: businesses.name })
      .from(ownerLogins)
      .innerJoin(businesses, eq(businesses.id, ownerLogins.businessId))
      .where(eq(ownerLogins.businessId, businessId))
      .limit(1)
  )[0];

/** Whose password a link changes, before anything is typed. */
export async function readPasswordLink(db: MysqlDbClient, token: unknown): Promise<PasswordLink> {
  const link = await findLink(db, "ownerPassword", token);
  const owner = link && (await loginOf(db, link.businessId!));
  if (!owner) throw new AuthError(LINK_OVER, 400);
  return { shopName: owner.shopName, login: (owner.login.phone ?? owner.login.email)! };
}

/**
 * The owner's new password. Browsers signed in with the old one are signed out (it may be why they
 * ask); tills have keys of their own and carry on.
 */
export async function resetPassword(
  db: MysqlDbClient,
  input: { token?: unknown; password?: unknown },
  now = Date.now(),
): Promise<void> {
  const passwordHash = await hashPassword(passwordOrThrow(input.password));
  const businessId = await withTransaction(db as unknown as Db, async (handle) => {
    const tx = handle as unknown as MysqlDbClient;
    const link = await findLink(tx, "ownerPassword", input.token, { now, lock: true });
    if (!link) throw new AuthError(LINK_OVER, 400);
    const shop = link.businessId!;
    await useUpLink(tx, link.id, now);
    await tx
      .update(ownerLogins)
      .set({ passwordHash, failedAttempts: 0, lockedUntil: null })
      .where(eq(ownerLogins.businessId, shop));
    const browsers = tx
      .select({ id: deviceTokens.deviceId })
      .from(deviceTokens)
      .where(and(eq(deviceTokens.businessId, shop), eq(deviceTokens.browser, true)));
    await tx
      .update(authSessions)
      .set({ revokedAt: now })
      .where(and(isNull(authSessions.revokedAt), inArray(authSessions.deviceId, browsers)));
    await tx
      .update(deviceTokens)
      .set({ revokedAt: now })
      .where(and(eq(deviceTokens.businessId, shop), eq(deviceTokens.browser, true), isNull(deviceTokens.revokedAt)));
    return shop;
  });
  await audit(db, { businessId, actor: null, action: "auth.passwordReset", summary: "The owner chose a new online password" });
}

export async function createShopInvite(
  tx: MysqlDbClient,
  admin: Admin,
  webUrl: string,
  input: { shopName: string; ownerName: string; login: string },
): Promise<SendLink> {
  const login = loginOrThrow(input.login);
  if ((await tx.select({ id: ownerLogins.id }).from(ownerLogins).where(loginWhere(login)).limit(1)).length)
    throw new AdminError("A shop with this phone or email already exists.", 409);
  const { token, expiresAt } = await createLink(tx, "shopInvite", {
    shopName: input.shopName,
    ownerName: input.ownerName,
    login: login.phone ?? login.email,
  });
  await recordActivity(tx, { admin, action: "shop.invite", summary: `Invited ${input.shopName} (${input.ownerName})` });
  return { url: `${webUrl}/#/start/${token}`, phone: login.phone ?? null, expiresAt };
}

/** What we already know about the new shop, to fill in for its owner. */
export async function readShopInvite(db: MysqlDbClient, token: unknown): Promise<ShopInvite> {
  const link = await findLink(db, "shopInvite", token);
  if (!link) throw new AuthError(LINK_OVER, 400);
  return { shopName: link.shopName!, ownerName: link.ownerName!, login: link.login! };
}
