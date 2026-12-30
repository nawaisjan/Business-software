import { and, eq, gte, isNull, lt, sql, type SQL } from "drizzle-orm";
import { accountLedger, accounts, items, parties, saleItems, saleReturns, sales, users, type DbClient } from "@business-suite/db";
import { now } from "@business-suite/types";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const TOP = 10;

export interface SalesTotals {
  /** Bill totals minus returns (what Home calls sales). */
  netSales: number;
  bills: number;
  /** Net sales ÷ bills (paisa, rounded). */
  avgBill: number;
  itemsSold: number;
  returns: number;
}

export interface SalesAnalytics {
  current: SalesTotals;
  /** The same length of time just before (for "vs previous period"); the range stops at now. */
  previous: SalesTotals;
  /** Net sales per day of the range, oldest first (day = range start + n days). */
  daily: { day: number; netSales: number }[];
  /** Bill totals by hour of day (0–23) and by weekday (0 = Sunday), local time. */
  byHour: number[];
  byWeekday: number[];
  topItems: { itemId: string; name: string; qty: number; sales: number }[];
  topCustomers: { partyId: string; name: string; bills: number; sales: number }[];
  /** Bills each person rang up (bill totals; staff who have left keep their rows), most sales first. */
  byStaff: { userId: string | null; name: string | null; left: boolean; bills: number; sales: number; avgBill: number }[];
  /** Received per account on sales, plus what went on khata. */
  payments: { accountName: string; amount: number }[];
  onKhata: number;
}

async function totals(db: DbClient, businessId: string, start: number, end: number): Promise<SalesTotals> {
  const inRange = salesBetween(businessId, start, end);
  const s = (
    await db
      .select({ total: sql<number>`COALESCE(SUM(${sales.total}), 0)`, bills: sql<number>`COUNT(*)` })
      .from(sales)
      .where(inRange)
  )[0];
  const qty = (
    await db
      .select({ qty: sql<number>`ROUND(COALESCE(SUM(${saleItems.qty}), 0), 3)` })
      .from(saleItems)
      .innerJoin(sales, eq(sales.id, saleItems.saleId))
      .where(inRange)
  )[0];
  const returns =
    (
      await db
        .select({ total: sql<number>`COALESCE(SUM(${saleReturns.total}), 0)` })
        .from(saleReturns)
        .where(
          and(
            eq(saleReturns.businessId, businessId),
            gte(saleReturns.date, start),
            lt(saleReturns.date, end),
            isNull(saleReturns.voidedAt),
          ),
        )
    )[0]?.total ?? 0;
  const bills = s?.bills ?? 0;
  const netSales = (s?.total ?? 0) - returns;
  return { netSales, bills, avgBill: bills ? Math.round(netSales / bills) : 0, itemsSold: qty?.qty ?? 0, returns };
}

/**
 * How sales are going (plans/research/insights.md). `utcOffsetMinutes` is the shop's local
 * offset (the screen sends it) so hours and weekdays are the shop's, not the server's.
 */
/** The items that sold most (by amount) among the sales `inRange` picks: Sales analytics and Home. */
export async function topSellingItems(db: DbClient, inRange: SQL, limit: number): Promise<SalesAnalytics["topItems"]> {
  return db
    .select({
      itemId: saleItems.itemId,
      name: items.name,
      qty: sql<number>`ROUND(SUM(${saleItems.qty}), 3)`,
      sales: sql<number>`SUM(${saleItems.lineTotal})`,
    })
    .from(saleItems)
    .innerJoin(sales, eq(sales.id, saleItems.saleId))
    .innerJoin(items, eq(items.id, saleItems.itemId))
    .where(inRange)
    .groupBy(saleItems.itemId)
    .orderBy(sql`SUM(${saleItems.lineTotal}) DESC`)
    .limit(limit);
}

/** Sales in [start, end) that weren't voided: what the analytics count. */
export const salesBetween = (businessId: string, start: number, end: number) =>
  and(eq(sales.businessId, businessId), gte(sales.date, start), lt(sales.date, end), isNull(sales.voidedAt))!;

export async function getSalesAnalytics(
  db: DbClient,
  input: { businessId: string; dateStart: number; dateEnd: number; utcOffsetMinutes: number; asOf?: number },
): Promise<SalesAnalytics> {
  const { businessId, dateStart } = input;
  // "This month" on the 5th covers 5 days, compared with the 5 days before — never future days.
  const dateEnd = Math.max(dateStart + 1, Math.min(input.dateEnd, input.asOf ?? now()));
  const offset = input.utcOffsetMinutes * 60_000;
  const inRange = salesBetween(businessId, dateStart, dateEnd);

  const days = Math.max(1, Math.ceil((dateEnd - dateStart) / DAY));
  const daily = Array.from({ length: days }, (_, i) => ({ day: dateStart + i * DAY, netSales: 0 }));
  const byHour = Array<number>(24).fill(0);
  const byWeekday = Array<number>(7).fill(0);
  for (const s of await db.select({ date: sales.date, total: sales.total }).from(sales).where(inRange)) {
    daily[Math.min(days - 1, Math.floor((s.date - dateStart) / DAY))]!.netSales += s.total;
    const local = new Date(s.date + offset);
    byHour[Math.floor(((s.date + offset) % DAY) / HOUR)]! += s.total;
    byWeekday[local.getUTCDay()]! += s.total;
  }
  for (const r of await db
    .select({ date: saleReturns.date, total: saleReturns.total })
    .from(saleReturns)
    .where(
      and(
        eq(saleReturns.businessId, businessId),
        gte(saleReturns.date, dateStart),
        lt(saleReturns.date, dateEnd),
        isNull(saleReturns.voidedAt),
      ),
    )) {
    daily[Math.min(days - 1, Math.floor((r.date - dateStart) / DAY))]!.netSales -= r.total;
  }

  const topItems = await topSellingItems(db, inRange, TOP);

  const topCustomers = await db
    .select({ partyId: parties.id, name: parties.name, bills: sql<number>`COUNT(*)`, sales: sql<number>`SUM(${sales.total})` })
    .from(sales)
    .innerJoin(parties, eq(parties.id, sales.partyId))
    .where(inRange)
    .groupBy(parties.id)
    .orderBy(sql`SUM(${sales.total}) DESC`)
    .limit(TOP);

  const byStaff = (
    await db
      .select({
        userId: users.id,
        name: users.name,
        archivedAt: users.archivedAt,
        bills: sql<number>`COUNT(*)`,
        sales: sql<number>`SUM(${sales.total})`,
      })
      .from(sales)
      .leftJoin(users, eq(users.id, sales.createdBy))
      .where(inRange)
      .groupBy(users.id, users.name, users.archivedAt)
      .orderBy(sql`SUM(${sales.total}) DESC`, users.name)
  ).map(({ archivedAt, ...r }) => ({ ...r, left: archivedAt != null, avgBill: Math.round(r.sales / r.bills) }));

  // Money received on bills of this period, by the account it went into.
  const payments = await db
    .select({ accountName: accounts.name, amount: sql<number>`SUM(${accountLedger.amountDelta})` })
    .from(accountLedger)
    .innerJoin(accounts, eq(accounts.id, accountLedger.accountId))
    .innerJoin(sales, eq(sales.id, accountLedger.refId))
    .where(and(eq(accountLedger.refType, "sale"), inRange))
    .groupBy(accounts.id)
    .orderBy(sql`SUM(${accountLedger.amountDelta}) DESC`);

  const current = await totals(db, businessId, dateStart, dateEnd);
  const billed =
    (
      await db
        .select({ total: sql<number>`COALESCE(SUM(${sales.total}), 0)` })
        .from(sales)
        .where(inRange)
    )[0]?.total ?? 0;
  const received = payments.reduce((s, p) => s + p.amount, 0);

  return {
    current,
    previous: await totals(db, businessId, dateStart - (dateEnd - dateStart), dateStart),
    daily,
    byHour,
    byWeekday,
    topItems,
    topCustomers,
    byStaff,
    payments,
    onKhata: Math.max(0, billed - received),
  };
}
