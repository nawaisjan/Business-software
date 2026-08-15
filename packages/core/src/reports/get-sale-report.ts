import { and, eq, gte, lt, desc } from "drizzle-orm";
import { sales, parties, type DbClient } from "@business-suite/db";

export interface SaleReportRow {
  id: string;
  invoiceNumber: string;
  date: number;
  partyName: string | null;
  total: number;
  paymentStatus: string;
}

export interface SaleReportResult {
  rows: SaleReportRow[];
  totalAmount: number;
  count: number;
}

export interface GetSaleReportInput {
  businessId: string;
  dateStart: number;
  dateEnd: number;
}

export async function getSaleReport(db: DbClient, input: GetSaleReportInput): Promise<SaleReportResult> {
  const rows = await db
    .select({
      id: sales.id,
      invoiceNumber: sales.invoiceNumber,
      date: sales.date,
      total: sales.total,
      paymentStatus: sales.paymentStatus,
      partyName: parties.name,
    })
    .from(sales)
    .leftJoin(parties, eq(parties.id, sales.partyId))
    .where(and(eq(sales.businessId, input.businessId), gte(sales.date, input.dateStart), lt(sales.date, input.dateEnd)))
    .orderBy(desc(sales.date));

  const totalAmount = rows.reduce((sum, r) => sum + r.total, 0);
  return { rows, totalAmount, count: rows.length };
}
