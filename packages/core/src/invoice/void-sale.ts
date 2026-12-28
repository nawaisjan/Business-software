import { and, eq, isNull } from "drizzle-orm";
import { branches, sales, saleReturns, stockLedger, ledgerEvents, accountLedger, type DbClient } from "@business-suite/db";
import type { FbrStatus } from "@business-suite/types";
import { deleteReasonSchema, type DeleteReasonInput } from "../validation/delete.schema";
import { withTransaction, updateRow, type Db } from "../lib/db";
import { reversalOf } from "../lib/fixed-id";
import { reverseJournal } from "../books/post-journal";
import { refuseIfClosed } from "../deletions/deletions";
import { now } from "@business-suite/types";

export interface VoidSaleContext {
  businessId: string;
  /**
   * The till's branch. A sale is voided or edited only at its own branch: its money was paid into
   * that branch's drawer, so taking it back anywhere else would leave both drawers wrong.
   */
  branchId?: string;
  /** Who is deleting it (from the session). */
  userId?: string;
  /** The owner says it is cancelled at FBR (fbr/cancel.ts): the only way to delete a bill FBR has. */
  cancelledAtFbr?: boolean;
}

/** A bill FBR has, or may have, stays as FBR got it: it is cancelled at FBR first (plans/research/fbr-integration.md). */
function refuseIfAtFbr(status: FbrStatus | null) {
  if (status === "sent") throw new Error("FBR has this bill, so it can't be deleted or changed. Cancel it on FBR first.");
  if (status === "sending") throw new Error("This bill is going to FBR now. Try again in a few minutes.");
  if (status === "unknown") throw new Error("We don't know if FBR got this bill. Check on FBR's website first.");
}

/** The sale, if it may be deleted or replaced now; otherwise throws why not. */
export async function assertSaleVoidable(tx: Db, ctx: VoidSaleContext, saleId: string) {
  const sale = (
    await tx
      .select()
      .from(sales)
      .where(and(eq(sales.id, saleId), eq(sales.businessId, ctx.businessId)))
  )[0];

  if (!sale) {
    throw new Error("Sale not found");
  }
  if (ctx.branchId && sale.branchId && sale.branchId !== ctx.branchId) {
    const [made] = await tx.select({ name: branches.name }).from(branches).where(eq(branches.id, sale.branchId));
    throw new Error(`This bill was made at ${made?.name}. Delete or change it at a ${made?.name} till, or take a return here.`);
  }
  if (sale.voidedAt) {
    throw new Error("This bill is already deleted.");
  }
  if (!ctx.cancelledAtFbr) refuseIfAtFbr(sale.fbrStatus);
  // A closed month stays as it was closed: its bills can't be deleted or changed (QuickBooks closing date, Xero lock date).
  await refuseIfClosed(tx, ctx.businessId, sale.date, "this bill");
  // Its return already put goods back and money or khata right; undoing the whole bill on top
  // would count them twice (plans/research/bills.md "Deleted bills").
  const [returned] = await tx
    .select({ id: saleReturns.id })
    .from(saleReturns)
    .where(and(eq(saleReturns.saleId, saleId), isNull(saleReturns.voidedAt)))
    .limit(1);
  if (returned) throw new Error("This bill has a return, so it can't be deleted or changed.");
  return sale;
}

/**
 * Reverses everything a sale touched — stock, the party's khata, and cash received —
 * by posting offsetting entries in every ledger it originally wrote to, never mutating
 * or deleting the original rows. Same reversal shape as record-party-payment.ts, just
 * extended to three ledger types instead of one, because a sale's effects span all
 * three at once. voidedAt is a display flag (like paymentStatus), not a rewrite of
 * ledger history — the actual money/stock movements stay fully append-only.
 */
/**
 * voidSale's body, for use inside an existing transaction (see replaceSale). `why` is the
 * reason a person gave for deleting it; an edit (replaceSale) has none: its new bill says why.
 */
export async function voidSaleInTx(tx: Db, ctx: VoidSaleContext, saleId: string, why: DeleteReasonInput | null = null) {
  const sale = await assertSaleVoidable(tx, ctx, saleId);

  const originalStockEntries = await tx
    .select()
    .from(stockLedger)
    .where(and(eq(stockLedger.refType, "sale"), eq(stockLedger.refId, saleId)));

  for (const entry of originalStockEntries) {
    await tx.insert(stockLedger).values({
      businessId: ctx.businessId,
      warehouseId: entry.warehouseId,
      itemId: entry.itemId,
      changeQty: -entry.changeQty,
      // Give back exactly the value the sale took out, so the average is restored.
      valueDelta: -entry.valueDelta,
      reason: "sale_void",
      ...reversalOf(ctx.businessId, entry.id),
      batchId: entry.batchId,
    });
  }

  // Every party-ledger effect of this sale — the receivable posted at creation, and
  // any payment sub-entry (at creation or via recordSalePayment) — is tagged with
  // this exact saleId as its refId, so one query catches all of them.
  if (sale.partyId) {
    const originalLedgerEvents = await tx.select().from(ledgerEvents).where(eq(ledgerEvents.refId, saleId));
    for (const event of originalLedgerEvents) {
      await tx.insert(ledgerEvents).values({
        businessId: ctx.businessId,
        partyId: event.partyId,
        amountDelta: -event.amountDelta,
        ...reversalOf(ctx.businessId, event.id),
      });
    }
  }

  const originalAccountEntries = await tx
    .select()
    .from(accountLedger)
    .where(and(eq(accountLedger.refType, "sale"), eq(accountLedger.refId, saleId)));

  for (const entry of originalAccountEntries) {
    await tx.insert(accountLedger).values({
      businessId: ctx.businessId,
      accountId: entry.accountId,
      amountDelta: -entry.amountDelta,
      reason: "Sale voided",
      ...reversalOf(ctx.businessId, entry.id),
    });
  }

  // An exchange credit this sale used becomes available again.
  await tx.update(saleReturns).set({ exchangeSaleId: null }).where(eq(saleReturns.exchangeSaleId, saleId));

  // The books: the sale's entries (and payments on it) mirrored, dated the day of the void.
  const voidedAt = now();
  await reverseJournal(tx, { businessId: ctx.businessId, date: "original", refTypes: ["sale", "sale_payment"], refId: saleId });
  return await updateRow(tx, sales, saleId, {
    voidedAt,
    voidedBy: ctx.userId ?? null,
    voidReason: why?.reason ?? null,
    voidNote: why?.note || null,
  });
}

/** Delete a sale (plans/research/bills.md "Deleted bills"): reversed in every ledger and kept, with who and why. */
export async function voidSale(db: DbClient, ctx: VoidSaleContext, saleId: string, why?: DeleteReasonInput) {
  const reason = why === undefined ? null : deleteReasonSchema.parse(why);
  return withTransaction(db, async (tx) => voidSaleInTx(tx, ctx, saleId, reason));
}
