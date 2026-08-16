import { and, eq, gte, lt, lte, desc, asc, inArray, like, sql } from "drizzle-orm";
import { sales, parties, accountLedger, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import type { PaymentStatus, PaymentMode, SaleChannel } from "@business-suite/types";

export interface SaleReportRow {
  id: string;
  invoiceNumber: string;
  date: number;
  partyName: string | null;
  total: number;
  balance: number;
  paymentStatus: string;
  paymentMode: string | null;
  channel: string;
  voidedAt: number | null;
}

export interface SaleReportResult {
  rows: SaleReportRow[];
  totalAmount: number;
  totalPaid: number;
  totalUnpaid: number;
  count: number;
}

export type SaleReportSort = "newest" | "oldest" | "amountDesc" | "amountAsc";

export interface GetSaleReportInput {
  businessId: string;
  dateStart: number;
  dateEnd: number;
  channels?: SaleChannel[];
  statuses?: PaymentStatus[];
  paymentModes?: PaymentMode[];
  /** Rupees — converted to paisa internally, like every other money input crossing IPC. */
  amountMin?: number;
  amountMax?: number;
  searchContact?: string;
  sortBy?: SaleReportSort;
}

/**
 * "Balance" is derived from account_ledger, not party ledger_events — account_ledger is
 * the one place every sale's actual cash received is recorded regardless of whether it
 * has a party (walk-in sales never touch ledger_events at all, see createSale). Both the
 * initial at-sale-time payment and any later recordSalePayment call tag their
 * account_ledger row with refType "sale" / refId <saleId>, so summing those per sale is
 * a complete, accurate "amount received against this invoice" figure.
 */
export async function getSaleReport(db: DbClient, input: GetSaleReportInput): Promise<SaleReportResult> {
  const conditions = [
    eq(sales.businessId, input.businessId),
    gte(sales.date, input.dateStart),
    lt(sales.date, input.dateEnd),
  ];

  if (input.channels && input.channels.length > 0) {
    conditions.push(inArray(sales.channel, input.channels));
  }
  if (input.statuses && input.statuses.length > 0) {
    conditions.push(inArray(sales.paymentStatus, input.statuses));
  }
  if (input.paymentModes && input.paymentModes.length > 0) {
    conditions.push(inArray(sales.paymentMode, input.paymentModes));
  }
  if (input.amountMin != null) {
    conditions.push(gte(sales.total, toPaisa(input.amountMin)));
  }
  if (input.amountMax != null) {
    conditions.push(lte(sales.total, toPaisa(input.amountMax)));
  }
  if (input.searchContact && input.searchContact.trim()) {
    conditions.push(like(parties.name, `%${input.searchContact.trim()}%`));
  }

  const orderBy =
    input.sortBy === "oldest"
      ? asc(sales.date)
      : input.sortBy === "amountDesc"
        ? desc(sales.total)
        : input.sortBy === "amountAsc"
          ? asc(sales.total)
          : desc(sales.date);

  const rows = await db
    .select({
      id: sales.id,
      invoiceNumber: sales.invoiceNumber,
      date: sales.date,
      total: sales.total,
      paymentStatus: sales.paymentStatus,
      paymentMode: sales.paymentMode,
      channel: sales.channel,
      voidedAt: sales.voidedAt,
      partyName: parties.name,
    })
    .from(sales)
    .leftJoin(parties, eq(parties.id, sales.partyId))
    .where(and(...conditions))
    .orderBy(orderBy);

  const received = rows.length
    ? await db
        .select({
          refId: accountLedger.refId,
          received: sql<number>`COALESCE(SUM(${accountLedger.amountDelta}), 0)`,
        })
        .from(accountLedger)
        .where(
          and(
            eq(accountLedger.refType, "sale"),
            inArray(
              accountLedger.refId,
              rows.map((r) => r.id),
            ),
          ),
        )
        .groupBy(accountLedger.refId)
    : [];

  const receivedBySaleId = new Map(received.map((r) => [r.refId, r.received]));

  // A voided sale owes nothing regardless of what it looked like before voiding — its
  // reversal entries are tagged refType "reversal", not "sale", so they're intentionally
  // excluded from the balance sum above; zero it out here rather than let stale
  // pre-void balances leak into the list.
  const resultRows: SaleReportRow[] = rows.map((r) => ({
    ...r,
    balance: r.voidedAt ? 0 : r.total - (receivedBySaleId.get(r.id) ?? 0),
  }));

  const activeRows = resultRows.filter((r) => !r.voidedAt);
  const totalAmount = activeRows.reduce((sum, r) => sum + r.total, 0);
  const totalUnpaid = activeRows.reduce((sum, r) => sum + Math.max(r.balance, 0), 0);
  const totalPaid = totalAmount - totalUnpaid;

  return { rows: resultRows, totalAmount, totalPaid, totalUnpaid, count: resultRows.length };
}
