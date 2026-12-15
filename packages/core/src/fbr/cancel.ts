import { and, eq } from "drizzle-orm";
import { sales, type DbClient } from "@business-suite/db";
import { assertSaleVoidable, voidSaleInTx, type VoidSaleContext } from "../invoice/void-sale";
import { deleteReasonSchema, type DeleteReasonInput } from "../validation/delete.schema";
import { updateRow, withTransaction } from "../lib/db";

/**
 * Cancelling a bill FBR has (plans/research/fbr-integration.md "Correcting and cancelling"): PRAL has
 * no call for it, so the owner cancels it on FBR's website and then says so here.
 */
async function sentBill(db: DbClient, ctx: VoidSaleContext, saleId: string) {
  const [sale] = await db
    .select({ status: sales.fbrStatus, voidedAt: sales.voidedAt })
    .from(sales)
    .where(and(eq(sales.id, saleId), eq(sales.businessId, ctx.businessId)));
  if (!sale) throw new Error("Sale not found.");
  if (sale.status === "cancelled") throw new Error("This bill is already cancelled.");
  if (sale.status !== "sent") throw new Error("Only a bill FBR has can be cancelled on FBR.");
  return sale;
}

/** Throws why the bill can't be cancelled here, so the owner knows before cancelling it at FBR (which can't be undone). */
export async function checkFbrCancel(db: DbClient, ctx: VoidSaleContext, saleId: string): Promise<void> {
  const sale = await sentBill(db, ctx, saleId);
  if (sale.voidedAt == null) await assertSaleVoidable(db, { ...ctx, cancelledAtFbr: true }, saleId);
}

/**
 * The owner cancelled it at FBR: the bill is deleted here (reversed in every ledger, with who and why)
 * and keeps FBR's number. One already deleted here (a till deleted it offline while the server was
 * sending it) needs no reason: it only stops being open at FBR.
 */
export async function cancelFbrBill(db: DbClient, ctx: VoidSaleContext, saleId: string, why?: DeleteReasonInput) {
  return withTransaction(db, async (tx) => {
    const sale = await sentBill(tx, ctx, saleId);
    if (sale.voidedAt == null)
      await voidSaleInTx(tx, { ...ctx, cancelledAtFbr: true }, saleId, deleteReasonSchema.parse(why ?? {}));
    return updateRow(tx, sales, saleId, { fbrStatus: "cancelled", fbrError: null });
  });
}
