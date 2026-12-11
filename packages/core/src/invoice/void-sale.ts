import { eq, and } from "drizzle-orm";
import { branches, sales, saleReturns, stockLedger, ledgerEvents, accountLedger, type DbClient } from "@business-suite/db";
import { withTransaction, updateRow, type Db } from "../lib/db";
import { reverseJournal } from "../books/post-journal";

export interface VoidSaleContext {
  businessId: string;
  /**
   * The till's branch. A sale is voided or edited only at its own branch: its money was paid into
   * that branch's drawer, so taking it back anywhere else would leave both drawers wrong.
   */
  branchId?: string;
}

/**
 * Reverses everything a sale touched — stock, the party's khata, and cash received —
 * by posting offsetting entries in every ledger it originally wrote to, never mutating
 * or deleting the original rows. Same reversal shape as record-party-payment.ts, just
 * extended to three ledger types instead of one, because a sale's effects span all
 * three at once. voidedAt is a display flag (like paymentStatus), not a rewrite of
 * ledger history — the actual money/stock movements stay fully append-only.
 */
/** voidSale's body, for use inside an existing transaction (see replaceSale). */
export async function voidSaleInTx(tx: Db, ctx: VoidSaleContext, saleId: string) {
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
    throw new Error(`This sale was made at ${made?.name}. Void or edit it at a ${made?.name} till, or take a return here.`);
  }
  if (sale.voidedAt) {
    throw new Error("This sale has already been voided.");
  }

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
      refType: "reversal",
      refId: entry.id,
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
        refType: "reversal",
        refId: event.id,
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
      refType: "reversal",
      refId: entry.id,
    });
  }

  // An exchange credit this sale used becomes available again.
  await tx.update(saleReturns).set({ exchangeSaleId: null }).where(eq(saleReturns.exchangeSaleId, saleId));

  // The books: the sale's entries (and payments on it) mirrored, dated the day of the void.
  const voidedAt = Date.now();
  await reverseJournal(tx, { businessId: ctx.businessId, date: voidedAt, refTypes: ["sale", "sale_payment"], refId: saleId });
  return await updateRow(tx, sales, saleId, { voidedAt });
}

export async function voidSale(db: DbClient, ctx: VoidSaleContext, saleId: string) {
  return withTransaction(db, async (tx) => voidSaleInTx(tx, ctx, saleId));
}
