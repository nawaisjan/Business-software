import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { sales, saleItems, saleReturns, saleReturnItems, parties, items, accountLedger } from "@business-suite/db";
import { billShares } from "./line-share";
import { type Db } from "../lib/db";
import { roundQty } from "../inventory/unit-decimals";

export interface ReturnableLine {
  saleItemId: string;
  itemId: string;
  itemName: string;
  /** The pack it was sold/bought in (null = the base unit) and its size; quantities here are in base units. */
  unitName: string | null;
  unitFactor: number;
  soldQty: number;
  returnedQty: number;
  /** Units that can still come back. */
  remainingQty: number;
  /** Paisa the customer paid for the whole line (after bill discount/tax). */
  billAmount: number;
  /** Paisa already refunded for this line. */
  refundedAmount: number;
  /** Paisa of sales tax inside billAmount, and how much of it earlier returns gave back. */
  lineTax: number;
  returnedTax: number;
  /** Paisa of further tax inside billAmount, and how much of it earlier returns gave back. */
  lineFurtherTax: number;
  returnedFurtherTax: number;
  /** Paisa of cost the line carried, and how much earlier returns took (null = unknown). */
  costTotal: number | null;
  returnedCost: number;
}

export interface ReturnableSale {
  saleId: string;
  invoiceNumber: string;
  date: number;
  partyId: string | null;
  partyName: string | null;
  total: number;
  /** Paisa received in cash/bank on this sale, and paisa already given back (cash or exchange credit). */
  paid: number;
  cashRefunded: number;
  /** Paisa returned so far, any method. */
  returnedTotal: number;
  /** Advance income tax (s.236H) on the sale, and how much of it earlier returns gave back. */
  advanceTax: number;
  advanceTaxReturned: number;
  /** The most that can still be refunded in cash (what was paid minus cash already refunded). */
  cashRefundCap: number;
  lines: ReturnableLine[];
}

/**
 * What can still be returned from a sale, line by line, and how much cash may still be
 * refunded. Used by the Return screen and, inside the transaction, by createSaleReturn —
 * so the screen and the rule can never disagree.
 */
export async function getReturnableSale(db: Db, businessId: string, saleId: string): Promise<ReturnableSale | null> {
  const sale = (
    await db
      .select({
        id: sales.id,
        invoiceNumber: sales.invoiceNumber,
        date: sales.date,
        partyId: sales.partyId,
        partyName: parties.name,
        subtotal: sales.subtotal,
        total: sales.total,
        advanceTax: sales.advanceTax,
        voidedAt: sales.voidedAt,
      })
      .from(sales)
      .leftJoin(parties, eq(parties.id, sales.partyId))
      .where(and(eq(sales.id, saleId), eq(sales.businessId, businessId)))
  )[0];
  if (!sale) return null;
  if (sale.voidedAt) throw new Error("This sale was voided, so it can't be returned.");

  const lines = await db
    .select({
      saleItemId: saleItems.id,
      itemId: saleItems.itemId,
      itemName: sql<string>`COALESCE(${saleItems.lineName}, ${items.name})`,
      qty: saleItems.qty,
      unitName: saleItems.unitName,
      unitFactor: saleItems.unitFactor,
      lineTotal: saleItems.lineTotal,
      amount: saleItems.amount,
      tax: saleItems.tax,
      furtherTax: saleItems.furtherTax,
      costTotal: saleItems.costTotal,
    })
    .from(saleItems)
    .innerJoin(items, eq(items.id, saleItems.itemId))
    .where(eq(saleItems.saleId, saleId))
    .orderBy(asc(saleItems.position));

  const returned = lines.length
    ? await db
        .select({
          saleItemId: saleReturnItems.saleItemId,
          qty: sql<number>`ROUND(SUM(${saleReturnItems.qty}), 3)`,
          refund: sql<number>`SUM(${saleReturnItems.refund})`,
          tax: sql<number>`SUM(${saleReturnItems.tax})`,
          furtherTax: sql<number>`SUM(${saleReturnItems.furtherTax})`,
          cost: sql<number>`COALESCE(SUM(${saleReturnItems.costTotal}), 0)`,
        })
        .from(saleReturnItems)
        // A deleted return gives its items back to be returned again.
        .innerJoin(saleReturns, eq(saleReturns.id, saleReturnItems.returnId))
        .where(
          and(
            inArray(
              saleReturnItems.saleItemId,
              lines.map((l) => l.saleItemId),
            ),
            isNull(saleReturns.voidedAt),
          ),
        )
        .groupBy(saleReturnItems.saleItemId)
    : [];
  const returnedBy = new Map(returned.map((r) => [r.saleItemId, r]));

  const paid =
    (
      await db
        .select({ sum: sql<number>`COALESCE(SUM(${accountLedger.amountDelta}), 0)` })
        .from(accountLedger)
        .where(and(eq(accountLedger.refType, "sale"), eq(accountLedger.refId, saleId)))
    )[0]?.sum ?? 0;
  // Exchange credit used on this sale counts as paid on it.
  const creditUsed =
    (
      await db
        .select({ sum: sql<number>`COALESCE(SUM(${saleReturns.total}), 0)` })
        .from(saleReturns)
        .where(eq(saleReturns.exchangeSaleId, saleId))
    )[0]?.sum ?? 0;
  const [refunds] = await db
    .select({
      // Cash and exchange credit both gave paid money back (khata only reduced what's owed).
      cash: sql<number>`COALESCE(SUM(CASE WHEN ${saleReturns.refundMethod} IN ('cash', 'exchange') THEN ${saleReturns.total} ELSE 0 END), 0)`,
      all: sql<number>`COALESCE(SUM(${saleReturns.total}), 0)`,
      advanceTax: sql<number>`COALESCE(SUM(${saleReturns.advanceTax}), 0)`,
    })
    .from(saleReturns)
    .where(and(eq(saleReturns.saleId, saleId), isNull(saleReturns.voidedAt)));
  const cashRefunded = refunds?.cash ?? 0;

  // Bills saved with per-line tax keep each line's own amount; older bills spread the total.
  const shares = lines.every((l) => l.amount != null)
    ? lines.map((l) => l.amount!)
    : billShares(
        lines.map((l) => l.lineTotal),
        sale.subtotal,
        sale.total,
      );
  return {
    saleId: sale.id,
    invoiceNumber: sale.invoiceNumber,
    date: sale.date,
    partyId: sale.partyId,
    partyName: sale.partyName,
    total: sale.total,
    paid,
    cashRefunded,
    returnedTotal: refunds?.all ?? 0,
    advanceTax: sale.advanceTax,
    advanceTaxReturned: Number(refunds?.advanceTax ?? 0),
    cashRefundCap: Math.max(0, paid + creditUsed - cashRefunded),
    lines: lines.map((line, i) => {
      const r = returnedBy.get(line.saleItemId);
      const returnedQty = r?.qty ?? 0;
      return {
        saleItemId: line.saleItemId,
        itemId: line.itemId,
        itemName: line.itemName,
        unitName: line.unitName,
        unitFactor: line.unitFactor,
        soldQty: line.qty,
        returnedQty,
        remainingQty: roundQty(line.qty - returnedQty),
        billAmount: shares[i]!,
        refundedAmount: r?.refund ?? 0,
        lineTax: line.tax,
        returnedTax: r?.tax ?? 0,
        lineFurtherTax: line.furtherTax,
        returnedFurtherTax: Number(r?.furtherTax ?? 0),
        costTotal: line.costTotal,
        returnedCost: r?.cost ?? 0,
      };
    }),
  };
}
