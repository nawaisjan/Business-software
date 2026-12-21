import { and, eq, inArray, isNull } from "drizzle-orm";
import { journalEntries, journalLines, saleReturns, sales, type DbClient, type Sale } from "@business-suite/db";
import { ledgerAccountFor } from "../books/chart";
import type { CreateSaleInput } from "../validation/sale.schema";
import { createSaleInTx, type CreateSaleContext } from "./create-sale";
import { assertSaleVoidable, voidSaleInTx } from "./void-sale";
import { withTransaction, type Db } from "../lib/db";

/**
 * "Edit" for a posted sale: posted sales are never modified, so an edit voids the
 * original (full reversal in every ledger) and posts the corrected sale — in ONE
 * transaction. Either both happen or neither does: if the original is missing or was
 * already voided, made at another branch, or the new sale is invalid, nothing changes.
 * The original is only voided at the moment the corrected sale is saved, never earlier.
 */
export async function replaceSale(db: DbClient, ctx: CreateSaleContext, originalSaleId: string, rawInput: CreateSaleInput) {
  return withTransaction(db, async (tx) => {
    await voidSaleInTx(tx, { businessId: ctx.businessId, branchId: ctx.branchId, userId: ctx.createdBy }, originalSaleId);
    return createSaleInTx(tx, { ...ctx, replacesSaleId: originalSaleId }, rawInput);
  });
}

/**
 * A bill edited on two devices while they were offline has two new bills. The later one stays and
 * the others are deleted, unless one can't go: FBR has it, it has a return, its month is closed, or
 * its customer has paid on it since. Returns what was done, for the activity log; null when only
 * one stands.
 */
export async function keepOneSaleEdit(tx: Db, businessId: string, saleId: string): Promise<string | null> {
  const edits: Sale[] = [];
  for (let from = [saleId]; from.length;) {
    const next = await tx
      .select()
      .from(sales)
      .where(and(eq(sales.businessId, businessId), inArray(sales.replacesSaleId, from)));
    edits.push(...next);
    from = next.map((s) => s.id);
  }
  const standing = edits.filter((s) => !s.voidedAt).sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1));
  if (standing.length < 2) return null;

  const paidSince = await tx
    .select({ saleId: journalEntries.refId })
    .from(journalEntries)
    .where(
      and(
        eq(journalEntries.refType, "sale_payment"),
        inArray(
          journalEntries.refId,
          standing.map((s) => s.id),
        ),
      ),
    );
  const mustStay: Sale[] = [];
  for (const sale of standing) {
    const canGo = await assertSaleVoidable(tx, { businessId }, sale.id).then(
      () => true,
      () => false,
    );
    if (!canGo || paidSince.some((p) => p.saleId === sale.id)) mustStay.push(sale);
  }
  const kept = mustStay[0] ?? standing[0]!;
  const extra = standing.filter((s) => s !== kept && !mustStay.includes(s));
  const extraIds = extra.map((s) => s.id);
  const credits = extraIds.length
    ? await tx.select({ id: saleReturns.id }).from(saleReturns).where(inArray(saleReturns.exchangeSaleId, extraIds))
    : [];
  for (const sale of extra) {
    const note = `Also changed on another device. ${kept.invoiceNumber} was kept.`;
    await voidSaleInTx(tx, { businessId }, sale.id, { reason: "duplicate", note });
  }
  // Deleting a bill frees the exchange credit it used; the bill that stays may have used the same one.
  if (credits.length && (await usedExchangeCredit(tx, businessId, kept.id)))
    await tx
      .update(saleReturns)
      .set({ exchangeSaleId: kept.id })
      .where(
        inArray(
          saleReturns.id,
          credits.map((c) => c.id),
        ),
      );

  const numbers = (list: Sale[]) => list.map((s) => s.invoiceNumber).join(" and ");
  return mustStay.length > 1
    ? `A bill was changed on two devices, and ${numbers(mustStay)} are both kept. Please check them and delete the wrong one.`
    : `A bill was changed on two devices. ${kept.invoiceNumber} was kept, ${numbers(extra)} was deleted.`;
}

async function usedExchangeCredit(tx: Db, businessId: string, saleId: string): Promise<boolean> {
  const [line] = await tx
    .select({ id: journalLines.id })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .where(
      and(
        eq(journalEntries.refType, "sale"),
        eq(journalEntries.refId, saleId),
        isNull(journalEntries.reversesId),
        eq(journalLines.ledgerAccountId, await ledgerAccountFor(tx, businessId, "customer_credit")),
      ),
    )
    .limit(1);
  return !!line;
}
