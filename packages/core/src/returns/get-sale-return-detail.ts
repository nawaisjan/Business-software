import { and, eq, asc, sql } from "drizzle-orm";
import { saleReturns, saleReturnItems, saleItems, sales, parties, items, type DbClient } from "@business-suite/db";

export interface SaleReturnDetail {
  id: string;
  returnNumber: string;
  /** The branch the return was taken at (its address prints on the note). */
  branchId: string | null;
  date: number;
  invoiceNumber: string | null;
  partyName: string | null;
  partyPhone: string | null;
  total: number;
  refundMethod: string;
  reason: string | null;
  lines: { itemName: string; qty: number; refund: number; restock: boolean }[];
}

/** A posted return, for printing its credit note. */
export async function getSaleReturnDetail(
  db: DbClient,
  input: { businessId: string; returnId: string },
): Promise<SaleReturnDetail | null> {
  const ret = (
    await db
      .select({
        id: saleReturns.id,
        returnNumber: saleReturns.returnNumber,
        branchId: saleReturns.branchId,
        date: saleReturns.date,
        invoiceNumber: sales.invoiceNumber,
        partyName: parties.name,
        partyPhone: parties.phone,
        total: saleReturns.total,
        refundMethod: saleReturns.refundMethod,
        reason: saleReturns.reason,
      })
      .from(saleReturns)
      .leftJoin(sales, eq(sales.id, saleReturns.saleId))
      .leftJoin(parties, eq(parties.id, saleReturns.partyId))
      .where(and(eq(saleReturns.id, input.returnId), eq(saleReturns.businessId, input.businessId)))
  )[0];
  if (!ret) return null;
  const lines = await db
    .select({
      itemName: sql<string>`COALESCE(${saleItems.lineName}, ${items.name})`,
      qty: saleReturnItems.qty,
      refund: saleReturnItems.refund,
      restock: saleReturnItems.restock,
    })
    .from(saleReturnItems)
    .innerJoin(items, eq(items.id, saleReturnItems.itemId))
    .leftJoin(saleItems, eq(saleItems.id, saleReturnItems.saleItemId))
    .where(eq(saleReturnItems.returnId, input.returnId))
    .orderBy(asc(saleReturnItems.position));
  return { ...ret, lines };
}
