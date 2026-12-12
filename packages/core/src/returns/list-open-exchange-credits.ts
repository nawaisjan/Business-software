import { and, desc, eq, isNull } from "drizzle-orm";
import { saleReturns, parties, type DbClient } from "@business-suite/db";

export interface OpenExchangeCredit {
  returnId: string;
  returnNumber: string;
  date: number;
  partyName: string | null;
  /** Paisa. */
  amount: number;
}

/** Exchange credits not yet used on a sale, newest first — so none is ever stranded. */
export async function listOpenExchangeCredits(db: DbClient, businessId: string): Promise<OpenExchangeCredit[]> {
  return await db
    .select({
      returnId: saleReturns.id,
      returnNumber: saleReturns.returnNumber,
      date: saleReturns.date,
      partyName: parties.name,
      amount: saleReturns.total,
    })
    .from(saleReturns)
    .leftJoin(parties, eq(parties.id, saleReturns.partyId))
    .where(
      and(
        eq(saleReturns.businessId, businessId),
        eq(saleReturns.refundMethod, "exchange"),
        isNull(saleReturns.exchangeSaleId),
        isNull(saleReturns.voidedAt),
      ),
    )
    .orderBy(desc(saleReturns.date))
    .limit(20);
}
