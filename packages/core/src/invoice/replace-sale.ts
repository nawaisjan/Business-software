import type { DbClient } from "@business-suite/db";
import type { CreateSaleInput } from "../validation/sale.schema";
import { createSaleInTx, type CreateSaleContext } from "./create-sale";
import { voidSaleInTx } from "./void-sale";
import { withTransaction } from "../lib/db";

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
