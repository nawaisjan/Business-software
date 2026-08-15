import { and, eq, gte, lt } from "drizzle-orm";
import { sales, purchases, parties, type DbClient } from "@business-suite/db";

export interface DayBookRow {
  id: string;
  type: "sale" | "purchase";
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
    .where(and(eq(sales.businessId, businessId), gte(sales.date, dateStart), lt(sales.date, dateEnd)));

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
    .where(and(eq(purchases.businessId, businessId), gte(purchases.date, dateStart), lt(purchases.date, dateEnd)));

  const rows: DayBookRow[] = [
    ...saleRows.map((r) => ({ ...r, type: "sale" as const, refNumber: r.refNumber ?? "" })),
    ...purchaseRows.map((r) => ({ ...r, type: "purchase" as const, refNumber: r.refNumber ?? "" })),
  ];

  return rows.sort((a, b) => b.date - a.date);
}
