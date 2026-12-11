import { eq, and, sql } from "drizzle-orm";
import { sales, accountLedger, ledgerEvents, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { recordSalePaymentSchema, type RecordSalePaymentInput } from "../validation/sale.schema";
import { postJournal } from "../books/post-journal";
import { withTransaction, updateRow } from "../lib/db";
import { openAccount } from "../lib/owned";

export interface RecordSalePaymentContext {
  businessId: string;
  /** The till's branch: cash goes only into its own drawer. */
  branchId?: string;
  /** Who took the payment (shown in the bill's history). */
  createdBy?: string;
}

/** Total cash already received against this sale, from the account ledger (paisa). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function receivedForSale(tx: any, saleId: string): Promise<number> {
  const row = (
    await tx
      .select({ received: sql<number>`COALESCE(SUM(${accountLedger.amountDelta}), 0)` })
      .from(accountLedger)
      .where(and(eq(accountLedger.refType, "sale"), eq(accountLedger.refId, saleId)))
  )[0];
  return row?.received ?? 0;
}

/**
 * Collecting money against a specific invoice after the fact — e.g. an unpaid or
 * partially-paid sale gets settled days later. Tags both ledger rows with refType
 * "sale" / refId <saleId> exactly like createSale's own initial payment sub-entry, so
 * getSaleReport's balance calculation (which sums account_ledger by that same refId)
 * picks this up automatically. paymentStatus is a derived display flag, recomputed
 * here from the real ledger total — the ledger rows themselves are still append-only.
 */
export async function recordSalePayment(db: DbClient, ctx: RecordSalePaymentContext, rawInput: RecordSalePaymentInput) {
  const input = recordSalePaymentSchema.parse(rawInput);
  const amountPaisa = toPaisa(input.amount);

  return withTransaction(db, async (tx) => {
    const sale = (
      await tx
        .select()
        .from(sales)
        .where(and(eq(sales.id, input.saleId), eq(sales.businessId, ctx.businessId)))
    )[0];

    if (!sale) {
      throw new Error("Sale not found");
    }
    if (sale.voidedAt) {
      throw new Error("This sale has been voided — payments can't be recorded against it.");
    }

    await openAccount(tx, ctx.businessId, input.accountId, ctx.branchId);
    const alreadyReceived = await receivedForSale(tx, sale.id);
    const remaining = sale.total - alreadyReceived;
    if (amountPaisa > remaining) {
      throw new Error(
        remaining <= 0
          ? "This sale is already fully paid."
          : `Amount is more than the remaining balance (Rs ${remaining / 100}).`,
      );
    }

    await tx.insert(accountLedger).values({
      businessId: ctx.businessId,
      accountId: input.accountId,
      amountDelta: amountPaisa,
      reason: "Sale payment received",
      refType: "sale",
      refId: sale.id,
      createdAt: input.date,
    });

    if (sale.partyId) {
      await tx.insert(ledgerEvents).values({
        businessId: ctx.businessId,
        partyId: sale.partyId,
        amountDelta: -amountPaisa,
        refType: "payment",
        refId: sale.id,
        createdAt: input.date,
      });
    }

    await postJournal(tx, {
      businessId: ctx.businessId,
      date: input.date,
      refType: "sale_payment",
      refId: sale.id,
      createdBy: ctx.createdBy,
      fromLedgers: [
        { refType: "sale", refIds: [sale.id] },
        { refType: "payment", refIds: [sale.id] },
      ],
      // An old unpaid walk-in bill: what's collected comes off the unnamed amount owed.
      lines: sale.partyId ? [] : [{ account: "receivable", amount: -amountPaisa }],
    });

    const totalReceived = alreadyReceived + amountPaisa;
    const paymentStatus = totalReceived <= 0 ? "unpaid" : totalReceived >= sale.total ? "paid" : "partial";

    return await updateRow(tx, sales, sale.id, { paymentStatus });
  });
}
