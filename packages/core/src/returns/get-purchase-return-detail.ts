import { and, eq, asc } from "drizzle-orm";
import { purchaseReturns, purchaseReturnItems, purchases, parties, items, type DbClient } from "@business-suite/db";

export interface PurchaseReturnDetail {
  id: string;
  returnNumber: string;
  /** The branch the return was taken at (its address prints on the note). */
  branchId: string | null;
  date: number;
  billNumber: string | null;
  partyName: string | null;
  partyPhone: string | null;
  total: number;
  refundMethod: string;
  reason: string | null;
  lines: { itemName: string; qty: number; amount: number }[];
}

/** A posted purchase return, for printing its debit note. */
export async function getPurchaseReturnDetail(db: DbClient, input: { businessId: string; returnId: string }): Promise<PurchaseReturnDetail | null> {
  const ret = (
    await db
      .select({
        id: purchaseReturns.id,
        returnNumber: purchaseReturns.returnNumber,
        branchId: purchaseReturns.branchId,
        date: purchaseReturns.date,
        billNumber: purchases.billNumber,
        partyName: parties.name,
        partyPhone: parties.phone,
        total: purchaseReturns.total,
        refundMethod: purchaseReturns.refundMethod,
        reason: purchaseReturns.reason,
      })
      .from(purchaseReturns)
      .leftJoin(purchases, eq(purchases.id, purchaseReturns.purchaseId))
      .leftJoin(parties, eq(parties.id, purchaseReturns.partyId))
      .where(and(eq(purchaseReturns.id, input.returnId), eq(purchaseReturns.businessId, input.businessId)))
  )[0];
  if (!ret) return null;
  const lines = await db
    .select({ itemName: items.name, qty: purchaseReturnItems.qty, amount: purchaseReturnItems.amount })
    .from(purchaseReturnItems)
    .innerJoin(items, eq(items.id, purchaseReturnItems.itemId))
    .where(eq(purchaseReturnItems.returnId, input.returnId))
    .orderBy(asc(purchaseReturnItems.position));
  return { ...ret, lines };
}
