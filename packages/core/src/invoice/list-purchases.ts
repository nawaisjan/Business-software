import { and, eq, gte, inArray, isNotNull, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { accountLedger, parties, purchaseReturns, purchases, type DbClient } from "@business-suite/db";
import type { PaymentStatus } from "@business-suite/types";
import { searchPartyIds } from "../search/full-text";
import { billKey, billPaymentStatus, matchPartyBills, owedOnBill } from "../ledger/bill-matching";
import { containsPattern, documentOrder, likeEscaped, type DocumentSort } from "../lib/sql";
import { deletedInfoFor, deletedInfoOf, type DeletedInfo } from "../deletions/deletions";

export interface PurchaseListRow {
  id: string;
  branchId: string | null;
  billNumber: string | null;
  date: number;
  partyName: string | null;
  total: number;
  /** Paid on this bill: when it was recorded, or later from the supplier's khata (ledger/bill-matching). */
  paid: number;
  /** Goods sent back to the supplier against this bill (any refund method). */
  returned: number;
  /** Still owed to the supplier on this bill. */
  onCredit: number;
  paymentStatus: string;
  /** When it was deleted (Deleted view); null while it counts. */
  voidedAt: number | null;
  /** Set in the Deleted view: who deleted it and why. */
  deleted?: DeletedInfo;
}

export interface PurchaseListResult {
  rows: PurchaseListRow[];
  /** Net of returns. */
  totalAmount: number;
  totalPaid: number;
  totalOnCredit: number;
  count: number;
}

export interface ListPurchasesInput {
  businessId: string;
  dateStart: number;
  dateEnd: number;
  statuses?: PaymentStatus[];
  /** The supplier's bill number (contains) or the supplier by name or phone. */
  search?: string;
  sortBy?: DocumentSort;
  /** Only this branch's purchases (plans/research/branches.md, B4). */
  branchId?: string;
  /** The Deleted view: only deleted purchases, with who deleted each and why (never counted). */
  deleted?: boolean;
}

/** What a screen may ask for; the shop comes from the session. */
export type PurchaseListFilters = Omit<ListPurchasesInput, "businessId" | "dateStart" | "dateEnd">;

/**
 * The Purchases page (plans/research/document-lists.md): every purchase bill in the range, with
 * what's paid and still owed on it, mirroring the sale list (a supplier's khata payments settle
 * the bills they're linked to, then the oldest; cash back from a return counts against what was paid).
 */
export async function listPurchases(db: DbClient, input: ListPurchasesInput): Promise<PurchaseListResult> {
  const conditions: (SQL | undefined)[] = [
    eq(purchases.businessId, input.businessId),
    gte(purchases.date, input.dateStart),
    lt(purchases.date, input.dateEnd),
    input.deleted ? isNotNull(purchases.voidedAt) : isNull(purchases.voidedAt),
  ];
  if (input.branchId) conditions.push(eq(purchases.branchId, input.branchId));
  const search = input.search?.trim();
  if (search) {
    const partyIds = await searchPartyIds(db, input.businessId, search, 500);
    conditions.push(
      or(
        likeEscaped(purchases.billNumber, containsPattern(search)),
        partyIds.length ? inArray(purchases.partyId, partyIds) : undefined,
      ),
    );
  }

  const rows = await db
    .select({
      id: purchases.id,
      billNumber: purchases.billNumber,
      branchId: purchases.branchId,
      date: purchases.date,
      total: purchases.total,
      paymentStatus: purchases.paymentStatus,
      voidedAt: purchases.voidedAt,
      partyId: purchases.partyId,
      partyName: parties.name,
    })
    .from(purchases)
    .leftJoin(parties, eq(parties.id, purchases.partyId))
    .where(and(...conditions))
    .orderBy(
      ...documentOrder(input.sortBy, {
        date: purchases.date,
        total: purchases.total,
        createdAt: purchases.createdAt,
        number: purchases.id,
      }),
    );

  const ids = rows.map((r) => r.id);
  if (input.deleted) {
    const info = await deletedInfoFor(db, input.businessId, "purchase", ids);
    const deletedRows = rows.map(({ partyId: _p, ...r }) => ({
      ...r,
      paid: 0,
      returned: 0,
      onCredit: 0,
      deleted: deletedInfoOf(info, r.id),
    }));
    return { rows: deletedRows, totalAmount: 0, totalPaid: 0, totalOnCredit: 0, count: deletedRows.length };
  }
  // Money out is negative on account_ledger; the purchase's own rows are what was paid on it.
  const paid = ids.length
    ? await db
        .select({ refId: accountLedger.refId, paid: sql<number>`COALESCE(-SUM(${accountLedger.amountDelta}), 0)` })
        .from(accountLedger)
        .where(
          and(
            eq(accountLedger.businessId, input.businessId),
            eq(accountLedger.refType, "purchase"),
            inArray(accountLedger.refId, ids),
          ),
        )
        .groupBy(accountLedger.refId)
    : [];
  const paidById = new Map(paid.map((p) => [p.refId, Number(p.paid)]));

  const returns = ids.length
    ? await db
        .select({
          purchaseId: purchaseReturns.purchaseId,
          returned: sql<number>`SUM(${purchaseReturns.total})`,
          cashBack: sql<number>`SUM(CASE WHEN ${purchaseReturns.refundMethod} = 'cash' THEN ${purchaseReturns.total} ELSE 0 END)`,
        })
        .from(purchaseReturns)
        .where(
          and(
            eq(purchaseReturns.businessId, input.businessId),
            inArray(purchaseReturns.purchaseId, ids),
            isNull(purchaseReturns.voidedAt),
          ),
        )
        .groupBy(purchaseReturns.purchaseId)
    : [];
  const returnsById = new Map(returns.map((r) => [r.purchaseId, r]));

  // A supplier's bill owes what's left after links and oldest-first matching of their khata.
  const matched = await matchPartyBills(db, input.businessId, { partyIds: rows.flatMap((r) => (r.partyId ? [r.partyId] : [])) });
  const allRows: PurchaseListRow[] = rows.map(({ partyId, ...r }) => {
    const ret = returnsById.get(r.id);
    const returned = Number(ret?.returned ?? 0);
    const worth = r.total - returned;
    const onCredit = partyId
      ? Math.max(owedOnBill(matched.get(partyId)?.items.get(billKey("purchase", r.id))), 0)
      : Math.max(worth - ((paidById.get(r.id) ?? 0) - Number(ret?.cashBack ?? 0)), 0);
    return { ...r, paid: worth - onCredit, returned, onCredit, paymentStatus: billPaymentStatus(onCredit, worth) };
  });
  const resultRows = input.statuses?.length
    ? allRows.filter((r) => input.statuses!.includes(r.paymentStatus as PaymentStatus))
    : allRows;

  const totalAmount = resultRows.reduce((s, r) => s + r.total - r.returned, 0);
  const totalOnCredit = resultRows.reduce((s, r) => s + r.onCredit, 0);
  return { rows: resultRows, totalAmount, totalPaid: totalAmount - totalOnCredit, totalOnCredit, count: resultRows.length };
}
