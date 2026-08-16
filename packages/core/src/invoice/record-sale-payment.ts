import { eq, and, sql } from "drizzle-orm";
import { sales, accountLedger, ledgerEvents, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { recordSalePaymentSchema, type RecordSalePaymentInput } from "../validation/sale.schema";

export interface RecordSalePaymentContext {
  businessId: string;
}

/**
 * Collecting money against a specific invoice after the fact — e.g. an unpaid or
 * partially-paid sale gets settled days later. Tags both ledger rows with refType
 * "sale" / refId <saleId> exactly like createSale's own initial payment sub-entry, so
 * getSaleReport's balance calculation (which sums account_ledger by that same refId)
 * picks this up automatically. paymentStatus is a derived display flag, recomputed
 * here from the real ledger total — the ledger rows themselves are still append-only.
 */
export function recordSalePayment(db: DbClient, ctx: RecordSalePaymentContext, rawInput: RecordSalePaymentInput) {
  const input = recordSalePaymentSchema.parse(rawInput);
  const amountPaisa = toPaisa(input.amount);

  return db.transaction((tx) => {
    const sale = tx
      .select()
      .from(sales)
      .where(and(eq(sales.id, input.saleId), eq(sales.businessId, ctx.businessId)))
      .get();

    if (!sale) {
      throw new Error("Sale not found");
    }

    tx.insert(accountLedger)
      .values({
        businessId: ctx.businessId,
        accountId: input.accountId,
        amountDelta: amountPaisa,
        reason: "Sale payment received",
        refType: "sale",
        refId: sale.id,
        createdAt: input.date,
      })
      .run();

    if (sale.partyId) {
      tx.insert(ledgerEvents)
        .values({
          businessId: ctx.businessId,
          partyId: sale.partyId,
          amountDelta: -amountPaisa,
          refType: "payment",
          refId: sale.id,
          createdAt: input.date,
        })
        .run();
    }

    const totalReceivedRow = tx
      .select({ received: sql<number>`COALESCE(SUM(${accountLedger.amountDelta}), 0)` })
      .from(accountLedger)
      .where(and(eq(accountLedger.refType, "sale"), eq(accountLedger.refId, sale.id)))
      .get();
    const totalReceived = totalReceivedRow?.received ?? 0;
    const paymentStatus = totalReceived <= 0 ? "unpaid" : totalReceived >= sale.total ? "paid" : "partial";

    return tx.update(sales).set({ paymentStatus }).where(eq(sales.id, sale.id)).returning().get();
  });
}
