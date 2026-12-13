import { and, eq, gte, isNotNull, isNull, lt, lte, inArray, notExists, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { sales, parties, accountLedger, saleReturns, users, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { searchPartyIds } from "../search/full-text";
import { billKey, billPaymentStatus, matchPartyBills, owedOnBill } from "../ledger/bill-matching";
import { containsPattern, documentOrder, likeEscaped, type DocumentSort } from "../lib/sql";
import type { DeleteReason, FbrStatus, PaymentStatus, PaymentMode, SaleChannel } from "@business-suite/types";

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
  /** Its FBR state; null = not a bill for FBR. */
  fbrStatus: FbrStatus | null;
  /** Deleted bills only: who deleted it, why, and the bill it was made again as ("Bring back"). */
  deleted?: { byName: string | null; reason: DeleteReason | null; note: string | null; remadeAs: string | null };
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
  /** The Deleted bills view (plans/research/bills.md "Deleted bills"): only bills a person deleted.
   * Off: only live bills. An edit's old bill is in neither (its new bill's history shows it). */
  deleted?: boolean;
  /** Only bills in these FBR states (the "FBR" filter). */
  fbrStatuses?: FbrStatus[];
  sortBy?: SaleReportSort;
}

/** What a screen may ask for; the shop, and a cashier's own-sales limit, come from the session. */
export type SaleListFilters = Omit<GetSaleReportInput, "businessId" | "dateStart" | "dateEnd">;

/**
 * "Balance" is what's still owed on each bill. A customer's bill: from their khata, matched
 * bill by bill (ledger/bill-matching). A walk-in bill: its own money, from account_ledger rows
 * tagged refType "sale" / refId <saleId> (at the sale and any later "Collect payment").
 * The payment status is worked out from the balance, so the Status filter runs after it.
 */
/** The bill an edit replaced a sale with. */
const replacement = alias(sales, "replacement");
const remade = alias(sales, "remade");

export async function getSaleReport(db: DbClient, input: GetSaleReportInput): Promise<SaleReportResult> {
  const conditions: (SQL | undefined)[] = [
    eq(sales.businessId, input.businessId),
    gte(sales.date, input.dateStart),
    lt(sales.date, input.dateEnd),
    input.deleted
      ? and(
          isNotNull(sales.voidedAt),
          notExists(db.select({ id: replacement.id }).from(replacement).where(eq(replacement.replacesSaleId, sales.id))),
        )
      : isNull(sales.voidedAt),
  ];

  if (input.channels && input.channels.length > 0) {
    conditions.push(inArray(sales.channel, input.channels));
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
  if (input.fbrStatuses?.length) conditions.push(inArray(sales.fbrStatus, input.fbrStatuses));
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
      fbrStatus: sales.fbrStatus,
      partyId: sales.partyId,
      partyName: parties.name,
      voidedByName: users.name,
      voidReason: sales.voidReason,
      voidNote: sales.voidNote,
    })
    .from(sales)
    .leftJoin(parties, eq(parties.id, sales.partyId))
    .leftJoin(users, eq(users.id, sales.voidedBy))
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
          and(
            inArray(
              saleReturns.saleId,
              rows.map((r) => r.id),
            ),
            isNull(saleReturns.voidedAt),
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

  // A customer's bill owes what's left after links and oldest-first matching of their khata
  // (ledger/bill-matching), so money paid on the khata shows on the bills it settled.
  const matched = await matchPartyBills(db, input.businessId, {
    partyIds: rows.flatMap((r) => (r.partyId && !r.voidedAt ? [r.partyId] : [])),
  });
  // A walk-in bill: still owed = total − paid + cash given back − everything returned (a cash
  // refund gave money back that had been paid; any return removes that much from what's owed).
  // A voided sale owes nothing.
  // A deleted bill made again ("Bring back") names the live bill it became.
  const remadeAs = new Map(
    input.deleted && rows.length
      ? (
          await db
            .select({ from: remade.remadeFromSaleId, number: remade.invoiceNumber })
            .from(remade)
            .where(
              and(
                inArray(
                  remade.remadeFromSaleId,
                  rows.map((r) => r.id),
                ),
                isNull(remade.voidedAt),
              ),
            )
        ).map((r) => [r.from, r.number])
      : [],
  );
  const allRows: SaleReportRow[] = rows.map(({ partyId, voidedByName, voidReason, voidNote, ...r }) => {
    const ret = returnsBySaleId.get(r.id);
    const returned = ret?.returned ?? 0;
    const balance = r.voidedAt
      ? 0
      : partyId
        ? owedOnBill(matched.get(partyId)?.items.get(billKey("sale", r.id)))
        : r.total - (receivedBySaleId.get(r.id) ?? 0) - (creditBySaleId.get(r.id) ?? 0) + (ret?.cashRefunded ?? 0) - returned;
    return {
      ...r,
      returned,
      balance,
      paymentStatus: r.voidedAt ? r.paymentStatus : billPaymentStatus(balance, r.total - returned),
      ...(r.voidedAt && {
        deleted: { byName: voidedByName, reason: voidReason, note: voidNote, remadeAs: remadeAs.get(r.id) ?? null },
      }),
    };
  });
  const resultRows = input.statuses?.length
    ? allRows.filter((r) => input.statuses!.includes(r.paymentStatus as PaymentStatus))
    : allRows;

  const activeRows = resultRows.filter((r) => !r.voidedAt);
  // Net sales: what was sold minus what came back.
  const totalAmount = activeRows.reduce((sum, r) => sum + r.total - r.returned, 0);
  const totalUnpaid = activeRows.reduce((sum, r) => sum + Math.max(r.balance, 0), 0);
  const totalPaid = totalAmount - totalUnpaid;

  return { rows: resultRows, totalAmount, totalPaid, totalUnpaid, count: resultRows.length };
}
