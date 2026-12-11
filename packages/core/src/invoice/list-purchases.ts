import { and, eq, gte, inArray, lt, or, sql, type SQL } from "drizzle-orm";
import { accountLedger, parties, purchaseReturns, purchases, type DbClient } from "@business-suite/db";
import type { PaymentStatus } from "@business-suite/types";
import { searchPartyIds } from "../search/full-text";
import { containsPattern, documentOrder, likeEscaped, type DocumentSort } from "../lib/sql";

export interface PurchaseListRow {
  id: string;
  branchId: string | null;
  billNumber: string | null;
  date: number;
  partyName: string | null;
  total: number;
  /** Paid out of a cash or bank account when the bill was recorded. */
  paid: number;
  /** Goods sent back to the supplier against this bill (any refund method). */
  returned: number;
  /** Left on the supplier's khata from this bill. Later supplier payments are on the khata, not tied to a bill. */
  onCredit: number;
  paymentStatus: string;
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
}

/** What a screen may ask for; the shop comes from the session. */
export type PurchaseListFilters = Omit<ListPurchasesInput, "businessId" | "dateStart" | "dateEnd">;

/**
 * The Purchases page (plans/research/document-lists.md): every purchase bill in the range,
 * with what was paid when it was recorded and what went on the supplier's khata, mirroring
 * the sale list's arithmetic (cash back from a return counts against what was paid).
 */
export async function listPurchases(db: DbClient, input: ListPurchasesInput): Promise<PurchaseListResult> {
  const conditions: (SQL | undefined)[] = [
    eq(purchases.businessId, input.businessId),
    gte(purchases.date, input.dateStart),
    lt(purchases.date, input.dateEnd),
  ];
  if (input.statuses?.length) conditions.push(inArray(purchases.paymentStatus, input.statuses));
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
        .where(and(eq(purchaseReturns.businessId, input.businessId), inArray(purchaseReturns.purchaseId, ids)))
        .groupBy(purchaseReturns.purchaseId)
    : [];
  const returnsById = new Map(returns.map((r) => [r.purchaseId, r]));

  const resultRows: PurchaseListRow[] = rows.map((r) => {
    const ret = returnsById.get(r.id);
    const returned = Number(ret?.returned ?? 0);
    const cashBack = Number(ret?.cashBack ?? 0);
    const paidOnBill = (paidById.get(r.id) ?? 0) - cashBack;
    return { ...r, paid: paidOnBill, returned, onCredit: Math.max(r.total - returned - paidOnBill, 0) };
  });

  const totalAmount = resultRows.reduce((s, r) => s + r.total - r.returned, 0);
  const totalOnCredit = resultRows.reduce((s, r) => s + r.onCredit, 0);
  return { rows: resultRows, totalAmount, totalPaid: totalAmount - totalOnCredit, totalOnCredit, count: resultRows.length };
}
