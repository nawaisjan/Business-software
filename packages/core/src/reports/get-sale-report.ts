import { and, eq, gte, lt, lte, inArray, or, sql, type SQL } from "drizzle-orm";
import { sales, parties, accountLedger, saleReturns, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { searchPartyIds } from "../search/full-text";
import { containsPattern, documentOrder, likeEscaped, type DocumentSort } from "../lib/sql";
import type { PaymentStatus, PaymentMode, SaleChannel } from "@business-suite/types";

export interface SaleReportRow {
  id: string;
  invoiceNumber: string;
  date: number;
  partyName: string | null;
  total: number;
  balance: number;
  /** Paisa given back on returns against this sale (any method). */
  returned: number;
  paymentStatus: string;
  paymentMode: string | null;
  channel: string;
  voidedAt: number | null;
  branchId: string | null;
}

export interface SaleReportResult {
  rows: SaleReportRow[];
  totalAmount: number;
  totalPaid: number;
  totalUnpaid: number;
  count: number;
}

export type SaleReportSort = DocumentSort;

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
  /** The bill number (contains) or the customer by name or phone. */
  search?: string;
  /** Only sales this user rang up (the owner's Staff filter, or a cashier's own list). */
  createdBy?: string;
  /** Only this branch's sales (plans/research/branches.md, B4). */
  branchId?: string;
  sortBy?: SaleReportSort;
}

/** What a screen may ask for; the shop, and a cashier's own-sales limit, come from the session. */
export type SaleListFilters = Omit<GetSaleReportInput, "businessId" | "dateStart" | "dateEnd">;

/**
 * "Balance" is derived from account_ledger, not party ledger_events — account_ledger is
 * the one place every sale's actual cash received is recorded regardless of whether it
 * has a party (walk-in sales never touch ledger_events at all, see createSale). Both the
 * initial at-sale-time payment and any later recordSalePayment call tag their
 * account_ledger row with refType "sale" / refId <saleId>, so summing those per sale is
 * a complete, accurate "amount received against this invoice" figure.
 */
export async function getSaleReport(db: DbClient, input: GetSaleReportInput): Promise<SaleReportResult> {
  const conditions: (SQL | undefined)[] = [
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
  if (input.branchId) conditions.push(eq(sales.branchId, input.branchId));
  if (input.createdBy) {
    conditions.push(eq(sales.createdBy, input.createdBy));
  }
  const search = input.search?.trim();
  if (search) {
    // The customer by name or phone goes through the search index.
    const partyIds = await searchPartyIds(db, input.businessId, search, 500);
    conditions.push(
      or(
        likeEscaped(sales.invoiceNumber, containsPattern(search)),
        partyIds.length ? inArray(sales.partyId, partyIds) : undefined,
      ),
    );
  }

  const rows = await db
    .select({
      id: sales.id,
      invoiceNumber: sales.invoiceNumber,
      branchId: sales.branchId,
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
    .orderBy(
      ...documentOrder(input.sortBy, {
        date: sales.date,
        total: sales.total,
        createdAt: sales.createdAt,
        number: sales.invoiceNumber,
      }),
    );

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

  const returns = rows.length
    ? await db
        .select({
          saleId: saleReturns.saleId,
          returned: sql<number>`SUM(${saleReturns.total})`,
          cashRefunded: sql<number>`SUM(CASE WHEN ${saleReturns.refundMethod} IN ('cash', 'exchange') THEN ${saleReturns.total} ELSE 0 END)`,
        })
        .from(saleReturns)
        .where(
          inArray(
            saleReturns.saleId,
            rows.map((r) => r.id),
          ),
        )
        .groupBy(saleReturns.saleId)
    : [];
  const returnsBySaleId = new Map(returns.map((r) => [r.saleId, r]));

  // Exchange credit used to pay for a sale counts as received on it.
  const credits = rows.length
    ? await db
        .select({ saleId: saleReturns.exchangeSaleId, credit: sql<number>`SUM(${saleReturns.total})` })
        .from(saleReturns)
        .where(
          inArray(
            saleReturns.exchangeSaleId,
            rows.map((r) => r.id),
          ),
        )
        .groupBy(saleReturns.exchangeSaleId)
    : [];
  const creditBySaleId = new Map(credits.map((c) => [c.saleId, c.credit]));

  // A voided sale owes nothing regardless of what it looked like before voiding — its
  // reversal entries are tagged refType "reversal", not "sale", so they're intentionally
  // excluded from the balance sum above; zero it out here rather than let stale
  // pre-void balances leak into the list.
  // Still owed = total − paid + cash given back − everything returned (a cash refund gave
  // money back that had been paid; any return removes that much from what's owed).
  const resultRows: SaleReportRow[] = rows.map((r) => {
    const ret = returnsBySaleId.get(r.id);
    const returned = ret?.returned ?? 0;
    return {
      ...r,
      returned,
      balance: r.voidedAt
        ? 0
        : r.total - (receivedBySaleId.get(r.id) ?? 0) - (creditBySaleId.get(r.id) ?? 0) + (ret?.cashRefunded ?? 0) - returned,
    };
  });

  const activeRows = resultRows.filter((r) => !r.voidedAt);
  // Net sales: what was sold minus what came back.
  const totalAmount = activeRows.reduce((sum, r) => sum + r.total - r.returned, 0);
  const totalUnpaid = activeRows.reduce((sum, r) => sum + Math.max(r.balance, 0), 0);
  const totalPaid = totalAmount - totalUnpaid;

  return { rows: resultRows, totalAmount, totalPaid, totalUnpaid, count: resultRows.length };
}
