import { and, asc, count, desc, eq, isNull, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { businesses } from "@business-suite/db/schema-mysql";
import { adminSettings, shopAccounts, shopPayments, type Admin } from "@business-suite/db/server";
import type { MysqlDbClient } from "@business-suite/db/mysql";
import { formatMoney, toPaisa } from "@business-suite/types";
import type { AdminCalls, DueRow, Page, PaymentRow } from "@business-suite/api/admin";
import { addDays, dayOf, daysBetween, lastDayOfMonths, startOfDay } from "../shops/days";
import { lastDaySql, monthlyPriceSql, readSettings, settingsRow, statusSql } from "../shops/standing";
import { recordActivity } from "./activity";
import { AdminError } from "./auth";
import { assertSeen, lockAccount, pageOf, selectShops, toShopRow } from "./shop-rows";

/** What shops pay us. Payments are never changed: a wrong one is cancelled by a row of its own. */

/** "Due soon": the trial or paid time ends within this many days. */
const SOON_DAYS = 7;

const cancelling = alias(shopPayments, "cancelling");
const later = alias(shopPayments, "later");
const laterCancelled = alias(shopPayments, "later_cancelled");

async function selectPayments(
  db: MysqlDbClient,
  { where, limit, offset = 0 }: { where?: SQL; limit: number; offset?: number },
): Promise<PaymentRow[]> {
  const newerStands = sql`EXISTS (SELECT 1 FROM ${shopPayments} later LEFT JOIN ${shopPayments} later_cancelled ON later_cancelled.cancels = later.id
    WHERE later.business_id = ${shopPayments.businessId} AND later.cancels IS NULL AND later_cancelled.id IS NULL
    AND (later.created_at > ${shopPayments.createdAt} OR (later.created_at = ${shopPayments.createdAt} AND later.id > ${shopPayments.id})))`;
  const rows = await db
    .select({
      payment: shopPayments,
      shopName: businesses.name,
      cancelledBy: cancelling.id,
      newerStands: sql<number>`${newerStands}`,
    })
    .from(shopPayments)
    .innerJoin(businesses, eq(businesses.id, shopPayments.businessId))
    .leftJoin(cancelling, eq(cancelling.cancels, shopPayments.id))
    .where(and(isNull(shopPayments.cancels), where))
    .orderBy(desc(shopPayments.createdAt), desc(shopPayments.id))
    .limit(limit)
    .offset(offset);
  return rows.map(({ payment: p, shopName, cancelledBy, newerStands }) => ({
    id: p.id,
    shopId: p.businessId,
    shopName,
    amount: p.amount,
    method: p.method,
    months: p.months,
    coversFrom: p.coversFrom,
    coversTo: p.coversTo,
    note: p.note,
    adminName: p.adminName,
    createdAt: p.createdAt,
    cancelled: cancelledBy != null,
    canCancel: cancelledBy == null && !Number(newerStands),
  }));
}

export const listShopPayments = (db: MysqlDbClient, shopId: string) =>
  selectPayments(db, { where: eq(shopPayments.businessId, shopId), limit: 50 });

export async function listPayments(db: MysqlDbClient, page: number): Promise<Page<PaymentRow>> {
  const [rows, [found]] = await Promise.all([
    selectPayments(db, pageOf(page)),
    db.select({ n: count() }).from(shopPayments).where(isNull(shopPayments.cancels)),
  ]);
  return { rows, total: found!.n };
}

const dueWhere = (view: "late" | "soon", today: string) =>
  view === "late"
    ? eq(statusSql(today), "late")
    : and(or(eq(statusSql(today), "trial"), eq(statusSql(today), "active")), sql`${lastDaySql} <= ${addDays(today, SOON_DAYS)}`);

const countDue = (db: MysqlDbClient, view: "late" | "soon", today: string) =>
  db
    .select({ n: count(), amount: sql<number>`COALESCE(SUM(${monthlyPriceSql}), 0)` })
    .from(businesses)
    .innerJoin(shopAccounts, eq(shopAccounts.businessId, businesses.id))
    .leftJoin(adminSettings, settingsRow)
    .where(dueWhere(view, today))
    .then(([row]) => row!);

/** Who has to pay: late shops, or those whose time ends within a week; the oldest day first. */
export async function listDue(db: MysqlDbClient, view: "late" | "soon", page: number): Promise<Page<DueRow>> {
  const today = dayOf(Date.now());
  const { limit, offset } = pageOf(page);
  const [rows, { n }] = await Promise.all([
    selectShops(db, today).where(dueWhere(view, today)).orderBy(asc(lastDaySql), asc(businesses.id)).limit(limit).offset(offset),
    countDue(db, view, today),
  ]);
  return { rows: rows.map((row) => ({ ...toShopRow(row, today), monthlyPrice: row.monthlyPrice })), total: n };
}

export async function paymentTotals(db: MysqlDbClient): Promise<AdminCalls["paymentsTotals"]["output"]> {
  const today = dayOf(Date.now());
  const [[received], late, soon] = await Promise.all([
    // A cancelling row is negative, so a payment recorded and cancelled adds up to nothing.
    db
      .select({ amount: sql<number>`COALESCE(SUM(${shopPayments.amount}), 0)` })
      .from(shopPayments)
      .where(sql`${shopPayments.createdAt} >= ${startOfDay(`${today.slice(0, 7)}-01`)}`),
    countDue(db, "late", today),
    countDue(db, "soon", today),
  ]);
  return { receivedThisMonth: received!.amount, lateShops: late.n, lateAmount: late.amount, soonShops: soon.n };
}

/**
 * What a payment for `months` pays for. It carries on from the last day, also when the shop is a
 * few days late (it kept working), but from today once the warning days are over or it had no end.
 */
async function coverage(tx: MysqlDbClient, lastDay: string | null, months: number) {
  const today = dayOf(Date.now());
  const { warningDays } = await readSettings(tx);
  const carriesOn = lastDay != null && daysBetween(lastDay, today) <= warningDays;
  const from = carriesOn ? addDays(lastDay, 1) : today;
  return { from, to: lastDayOfMonths(from, months) };
}

export async function previewPayment(db: MysqlDbClient, shopId: string, months: number) {
  const [account] = await db.select().from(shopAccounts).where(eq(shopAccounts.businessId, shopId)).limit(1);
  return coverage(db, account?.paidUntil ?? account?.trialEndsOn ?? null, months);
}

/** Records a payment and opens the shop again if it was stopped. Sent twice with the same id, it counts once. */
export async function addPayment(
  tx: MysqlDbClient,
  admin: Admin,
  input: AdminCalls["paymentAdd"]["input"],
): Promise<{ paidUntil: string }> {
  const { shop, account, lastDay } = await lockAccount(tx, input.shopId);
  const [already] = await tx.select().from(shopPayments).where(eq(shopPayments.id, input.id)).limit(1);
  if (already) {
    if (already.businessId !== input.shopId) throw new AdminError("This payment is already recorded for another shop.", 409);
    return { paidUntil: already.coversTo };
  }
  assertSeen(lastDay, input.seenLastDay);
  const { from, to } = await coverage(tx, lastDay, input.months);
  const amount = toPaisa(input.amount);
  await tx.insert(shopPayments).values({
    id: input.id,
    businessId: input.shopId,
    amount,
    method: input.method,
    months: input.months,
    coversFrom: from,
    coversTo: to,
    previousPaidUntil: account.paidUntil,
    note: input.note || null,
    adminId: admin.id,
    adminName: admin.name,
  });
  await tx
    .update(shopAccounts)
    .set({ paidUntil: to, stoppedAt: null, stopReason: null })
    .where(eq(shopAccounts.businessId, input.shopId));
  await recordActivity(tx, {
    admin,
    action: "payment.add",
    businessId: input.shopId,
    summary: `${shop.name} paid ${formatMoney(amount)}, until ${to}`,
  });
  return { paidUntil: to };
}

/** Takes back a payment recorded by mistake: the newest one first, so the dates go back step by step. */
export async function cancelPayment(tx: MysqlDbClient, admin: Admin, paymentId: string): Promise<void> {
  const [payment] = await tx.select().from(shopPayments).where(eq(shopPayments.id, paymentId)).limit(1);
  if (!payment || payment.cancels) throw new AdminError("This payment wasn't found.");
  const { shop, account } = await lockAccount(tx, payment.businessId);
  const [newest] = await tx
    .select({ id: later.id })
    .from(later)
    .leftJoin(laterCancelled, eq(laterCancelled.cancels, later.id))
    .where(and(eq(later.businessId, payment.businessId), isNull(later.cancels), isNull(laterCancelled.id)))
    .orderBy(desc(later.createdAt), desc(later.id))
    .limit(1);
  if (newest?.id !== payment.id)
    throw new AdminError("Only the newest payment can be cancelled. If this one is wrong, cancel the newer ones first.", 409);

  await tx.insert(shopPayments).values({
    ...payment,
    id: crypto.randomUUID(),
    amount: -payment.amount,
    cancels: payment.id,
    note: null,
    adminId: admin.id,
    adminName: admin.name,
    createdAt: Date.now(),
  });
  // Days given since the payment stay given.
  const extraDays = account.paidUntil ? daysBetween(payment.coversTo, account.paidUntil) : 0;
  const before = payment.previousPaidUntil;
  await tx
    .update(shopAccounts)
    .set({
      paidUntil: before && addDays(before, extraDays),
      ...(!before && account.trialEndsOn && { trialEndsOn: addDays(account.trialEndsOn, extraDays) }),
    })
    .where(eq(shopAccounts.businessId, payment.businessId));
  await recordActivity(tx, {
    admin,
    action: "payment.cancel",
    businessId: payment.businessId,
    summary: `Cancelled ${shop.name}'s payment of ${formatMoney(payment.amount)}`,
  });
}
