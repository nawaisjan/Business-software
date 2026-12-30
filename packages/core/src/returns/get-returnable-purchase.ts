import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  purchases,
  purchaseItems,
  purchaseReturns,
  purchaseReturnItems,
  parties,
  items,
  accountLedger,
} from "@business-suite/db";
import { type Db } from "../lib/db";
import { roundQty } from "../inventory/unit-decimals";

export interface ReturnablePurchaseLine {
  purchaseItemId: string;
  itemId: string;
  itemName: string;
  /** The pack it was sold/bought in (null = the base unit) and its size; quantities here are in base units. */
  unitName: string | null;
  unitFactor: number;
  boughtQty: number;
  returnedQty: number;
  remainingQty: number;
  /** Paisa for the whole line (qty × purchase rate, input tax included) and what earlier returns took. */
  lineTotal: number;
  returnedAmount: number;
  /** Paisa of input tax inside lineTotal, and how much of it earlier returns reversed. */
  lineTax: number;
  returnedTax: number;
}

export interface ReturnablePurchase {
  purchaseId: string;
  billNumber: string | null;
  date: number;
  warehouseId: string | null;
  partyId: string | null;
  partyName: string | null;
  total: number;
  /** The most the supplier can give back in cash: what was paid on this purchase minus cash already returned. */
  cashRefundCap: number;
  lines: ReturnablePurchaseLine[];
}

/** What can still go back to the supplier from a purchase, line by line (screen and rule share it). */
export async function getReturnablePurchase(db: Db, businessId: string, purchaseId: string): Promise<ReturnablePurchase | null> {
  const purchase = (
    await db
      .select({
        id: purchases.id,
        billNumber: purchases.billNumber,
        date: purchases.date,
        warehouseId: purchases.warehouseId,
        partyId: purchases.partyId,
        partyName: parties.name,
        total: purchases.total,
        voidedAt: purchases.voidedAt,
      })
      .from(purchases)
      .leftJoin(parties, eq(parties.id, purchases.partyId))
      .where(and(eq(purchases.id, purchaseId), eq(purchases.businessId, businessId)))
  )[0];
  if (!purchase) return null;
  if (purchase.voidedAt) throw new Error("This purchase was deleted, so it can't be returned.");

  const lines = await db
    .select({
      purchaseItemId: purchaseItems.id,
      itemId: purchaseItems.itemId,
      itemName: items.name,
      qty: purchaseItems.qty,
      unitName: purchaseItems.unitName,
      unitFactor: purchaseItems.unitFactor,
      lineTotal: purchaseItems.lineTotal,
      amount: purchaseItems.amount,
      tax: purchaseItems.tax,
    })
    .from(purchaseItems)
    .innerJoin(items, eq(items.id, purchaseItems.itemId))
    .where(eq(purchaseItems.purchaseId, purchaseId))
    .orderBy(asc(purchaseItems.position));

  const returned = lines.length
    ? await db
        .select({
          purchaseItemId: purchaseReturnItems.purchaseItemId,
          qty: sql<number>`ROUND(SUM(${purchaseReturnItems.qty}), 3)`,
          amount: sql<number>`SUM(${purchaseReturnItems.amount})`,
          tax: sql<number>`SUM(${purchaseReturnItems.tax})`,
        })
        .from(purchaseReturnItems)
        // A deleted return gives its items back to be returned again.
        .innerJoin(purchaseReturns, eq(purchaseReturns.id, purchaseReturnItems.returnId))
        .where(
          and(
            inArray(
              purchaseReturnItems.purchaseItemId,
              lines.map((l) => l.purchaseItemId),
            ),
            isNull(purchaseReturns.voidedAt),
          ),
        )
        .groupBy(purchaseReturnItems.purchaseItemId)
    : [];
  const returnedBy = new Map(returned.map((r) => [r.purchaseItemId, r]));

  // Money paid out on the purchase is negative in the account ledger.
  const paid = -(
    (
      await db
        .select({ sum: sql<number>`COALESCE(SUM(${accountLedger.amountDelta}), 0)` })
        .from(accountLedger)
        .where(and(eq(accountLedger.refType, "purchase"), eq(accountLedger.refId, purchaseId)))
    )[0]?.sum ?? 0
  );
  const cashBack =
    (
      await db
        .select({ sum: sql<number>`COALESCE(SUM(${purchaseReturns.total}), 0)` })
        .from(purchaseReturns)
        .where(
          and(
            eq(purchaseReturns.purchaseId, purchaseId),
            eq(purchaseReturns.refundMethod, "cash"),
            isNull(purchaseReturns.voidedAt),
          ),
        )
    )[0]?.sum ?? 0;

  return {
    purchaseId: purchase.id,
    billNumber: purchase.billNumber,
    date: purchase.date,
    warehouseId: purchase.warehouseId,
    partyId: purchase.partyId,
    partyName: purchase.partyName,
    total: purchase.total,
    cashRefundCap: Math.max(0, paid - cashBack),
    lines: lines.map((line) => {
      const r = returnedBy.get(line.purchaseItemId);
      const returnedQty = r?.qty ?? 0;
      return {
        purchaseItemId: line.purchaseItemId,
        itemId: line.itemId,
        itemName: line.itemName,
        unitName: line.unitName,
        unitFactor: line.unitFactor,
        boughtQty: line.qty,
        returnedQty,
        remainingQty: roundQty(line.qty - returnedQty),
        // Lines saved before sales tax have no amount: their total is qty × rate.
        lineTotal: line.amount ?? line.lineTotal,
        returnedAmount: r?.amount ?? 0,
        lineTax: line.tax,
        returnedTax: r?.tax ?? 0,
      };
    }),
  };
}
