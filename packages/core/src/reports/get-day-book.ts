import { and, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { sales, purchases, saleReturns, purchaseReturns, expenses, parties, type DbClient } from "@business-suite/db";

export interface DayBookRow {
  id: string;
  type: "sale" | "purchase" | "sale_return" | "purchase_return" | "expense";
  date: number;
  refNumber: string;
  partyName: string | null;
  total: number;
  paymentStatus: string;
}

export interface GetDayBookInput {
  businessId: string;
  dateStart: number;
  dateEnd: number;
}

/**
 * A chronological log of every sale and purchase in the range — the day-to-day
 * activity log (brief §4.7's Day Book). Precise cash-in/cash-out with a running
 * balance is a different question, answered by the Cash Flow report instead.
 */
export async function getDayBook(db: DbClient, input: GetDayBookInput): Promise<DayBookRow[]> {
  const { businessId, dateStart, dateEnd } = input;

  const saleRows = await db
    .select({
      id: sales.id,
      date: sales.date,
      refNumber: sales.invoiceNumber,
      partyName: parties.name,
      total: sales.total,
      paymentStatus: sales.paymentStatus,
    })
    .from(sales)
    .leftJoin(parties, eq(parties.id, sales.partyId))
    .where(
      and(
        eq(sales.businessId, businessId),
        gte(sales.date, dateStart),
        lt(sales.date, dateEnd),
        // Voided sales are fully reversed — they're not activity for the day.
        isNull(sales.voidedAt),
      ),
    );

  const purchaseRows = await db
    .select({
      id: purchases.id,
      date: purchases.date,
      refNumber: purchases.billNumber,
      partyName: parties.name,
      total: purchases.total,
      paymentStatus: purchases.paymentStatus,
    })
    .from(purchases)
    .leftJoin(parties, eq(parties.id, purchases.partyId))
    .where(
      and(
        eq(purchases.businessId, businessId),
        gte(purchases.date, dateStart),
        lt(purchases.date, dateEnd),
        isNull(purchases.voidedAt),
      ),
    );

  const returnRows = await db
    .select({
      id: saleReturns.id,
      date: saleReturns.date,
      refNumber: saleReturns.returnNumber,
      partyName: parties.name,
      total: saleReturns.total,
      paymentStatus: saleReturns.refundMethod,
    })
    .from(saleReturns)
    .leftJoin(parties, eq(parties.id, saleReturns.partyId))
    .where(
      and(
        eq(saleReturns.businessId, businessId),
        gte(saleReturns.date, dateStart),
        lt(saleReturns.date, dateEnd),
        isNull(saleReturns.voidedAt),
      ),
    );

  const purchaseReturnRows = await db
    .select({
      id: purchaseReturns.id,
      date: purchaseReturns.date,
      refNumber: purchaseReturns.returnNumber,
      partyName: parties.name,
      total: purchaseReturns.total,
      paymentStatus: purchaseReturns.refundMethod,
    })
    .from(purchaseReturns)
    .leftJoin(parties, eq(parties.id, purchaseReturns.partyId))
    .where(
      and(
        eq(purchaseReturns.businessId, businessId),
        gte(purchaseReturns.date, dateStart),
        lt(purchaseReturns.date, dateEnd),
        isNull(purchaseReturns.voidedAt),
      ),
    );

  // Expenses: the category is the reference; voided ones aren't the day's activity.
  const expenseRows = await db
    .select({
      id: expenses.id,
      date: expenses.date,
      refNumber: expenses.category,
      partyName: parties.name,
      total: expenses.amount,
      paymentStatus: sql<string>`'paid'`,
    })
    .from(expenses)
    .leftJoin(parties, eq(parties.id, expenses.partyId))
    .where(
      and(
        eq(expenses.businessId, businessId),
        gte(expenses.date, dateStart),
        lt(expenses.date, dateEnd),
        isNull(expenses.voidedAt),
      ),
    );

  const rows: DayBookRow[] = [
    ...saleRows.map((r) => ({ ...r, type: "sale" as const, refNumber: r.refNumber ?? "" })),
    ...purchaseRows.map((r) => ({ ...r, type: "purchase" as const, refNumber: r.refNumber ?? "" })),
    // paymentStatus carries how the money went back ("cash" / "khata").
    ...returnRows.map((r) => ({ ...r, type: "sale_return" as const })),
    ...purchaseReturnRows.map((r) => ({ ...r, type: "purchase_return" as const })),
    ...expenseRows.map((r) => ({ ...r, type: "expense" as const })),
  ];

  return rows.sort((a, b) => b.date - a.date);
}
