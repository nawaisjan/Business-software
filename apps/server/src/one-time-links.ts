import { and, eq, gt, isNull } from "drizzle-orm";
import { oneTimeLinks } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import { hashToken, newToken } from "./tokens";

/** Links that work once and for a short time (the table says what each kind is for). Only a hash of the token is kept. */
type LinkRow = typeof oneTimeLinks.$inferSelect;
type LinkKind = LinkRow["kind"];

const HOUR_MS = 60 * 60_000;
const VALID_FOR: Record<LinkKind, number> = {
  ownerPassword: 24 * HOUR_MS,
  shopInvite: 7 * 24 * HOUR_MS,
  teamInvite: 24 * HOUR_MS,
};

type LinkFor = Pick<typeof oneTimeLinks.$inferInsert, "businessId" | "adminId" | "shopName" | "ownerName" | "login">;

/** A new link's token. For the same shop's password or the same team member, earlier links stop working. */
export async function createLink(
  tx: MysqlDbClient,
  kind: LinkKind,
  about: LinkFor,
  now = Date.now(),
): Promise<{ token: string; expiresAt: number }> {
  const same = about.adminId
    ? eq(oneTimeLinks.adminId, about.adminId)
    : about.businessId
      ? eq(oneTimeLinks.businessId, about.businessId)
      : eq(oneTimeLinks.login, about.login!);
  await tx
    .update(oneTimeLinks)
    .set({ usedAt: now })
    .where(and(eq(oneTimeLinks.kind, kind), same, isNull(oneTimeLinks.usedAt)));
  const token = newToken();
  const expiresAt = now + VALID_FOR[kind];
  await tx.insert(oneTimeLinks).values({ kind, ...about, tokenHash: hashToken(token), createdAt: now, expiresAt });
  return { token, expiresAt };
}

/** The link behind a token while it still works, or null. `lock`: inside the transaction that will use it up. */
export async function findLink(
  db: MysqlDbClient,
  kind: LinkKind,
  token: unknown,
  { now = Date.now(), lock = false } = {},
): Promise<LinkRow | null> {
  if (typeof token !== "string" || !token) return null;
  const query = db
    .select()
    .from(oneTimeLinks)
    .where(
      and(
        eq(oneTimeLinks.tokenHash, hashToken(token)),
        eq(oneTimeLinks.kind, kind),
        isNull(oneTimeLinks.usedAt),
        gt(oneTimeLinks.expiresAt, now),
      ),
    )
    .limit(1);
  const [link] = lock ? await query.for("update") : await query;
  return link ?? null;
}

export async function useUpLink(tx: MysqlDbClient, id: string, now = Date.now()): Promise<void> {
  await tx.update(oneTimeLinks).set({ usedAt: now }).where(eq(oneTimeLinks.id, id));
}
