import { and, eq, sql } from "drizzle-orm";
import { purchaseReturns, saleReturns, sales, type DbClient } from "@business-suite/db";
import { deleteReasonSchema, type DeleteReasonInput } from "../validation/delete.schema";
import { withTransaction, updateRow, type Db } from "../lib/db";
import { recordDeletion, refuseIfClosed, refuseOtherBranch, type DeleteContext } from "../deletions/deletions";
import { deleteEffects, reverseDocument, type DeleteEffects } from "../deletions/reverse-document";
import { now } from "@business-suite/types";

export type ReturnKind = "sale" | "purchase";

/** Per kind: its ledger refType and what the undo rows say. */
const RETURNS = {
  sale: { refType: "sale_return", stockReason: "sale_return_void", moneyReason: "Sale return deleted" },
  purchase: {
    refType: "purchase_return",
    stockReason: "purchase_return_void",
    moneyReason: "Return to supplier deleted",
  },
} as const;

interface FoundReturn {
  id: string;
  branchId: string | null;
  date: number;
  voidedAt: number | null;
  /** A sale return's exchange credit, when a later bill used it. */
  exchangeSaleId: string | null;
}

async function findReturn(tx: Db, businessId: string, kind: ReturnKind, returnId: string): Promise<FoundReturn> {
  const [found] =
    kind === "sale"
      ? await tx
          .select({
            id: saleReturns.id,
            branchId: saleReturns.branchId,
            date: saleReturns.date,
            voidedAt: saleReturns.voidedAt,
            exchangeSaleId: saleReturns.exchangeSaleId,
          })
          .from(saleReturns)
          .where(and(eq(saleReturns.id, returnId), eq(saleReturns.businessId, businessId)))
      : await tx
          .select({
            id: purchaseReturns.id,
            branchId: purchaseReturns.branchId,
            date: purchaseReturns.date,
            voidedAt: purchaseReturns.voidedAt,
            exchangeSaleId: sql<null>`NULL`,
          })
          .from(purchaseReturns)
          .where(and(eq(purchaseReturns.id, returnId), eq(purchaseReturns.businessId, businessId)));
  if (!found) throw new Error("Return not found.");
  return found;
}

async function checkReturn(tx: Db, ctx: DeleteContext, kind: ReturnKind, ret: FoundReturn): Promise<DeleteEffects> {
  const refused = (blocked: string): DeleteEffects => ({ blocked, belowZero: [], money: [] });
  if (ret.voidedAt) return refused("This return is already deleted.");
  try {
    await refuseOtherBranch(tx, ctx, ret.branchId, "This return");
    await refuseIfClosed(tx, ctx.businessId, ret.date, "this return");
  } catch (e) {
    return refused((e as Error).message);
  }
  // Exchange credit already spent on a new bill: undoing the return would leave that bill paid by nothing.
  if (ret.exchangeSaleId) {
    const [bill] = await tx.select({ number: sales.invoiceNumber }).from(sales).where(eq(sales.id, ret.exchangeSaleId));
    return refused(`Its credit was used on bill ${bill?.number}, so it can't be deleted. Delete that bill first.`);
  }
  return deleteEffects(tx, ctx.businessId, { refType: RETURNS[kind].refType, refId: ret.id });
}

/** For the delete box: whether this return can be deleted, which stock would go below zero, and the money that moves back. */
export async function checkReturnDelete(db: DbClient, ctx: DeleteContext, kind: ReturnKind, returnId: string) {
  return checkReturn(db, ctx, kind, await findReturn(db, ctx.businessId, kind, returnId));
}

/**
 * Delete a sale return or a return to the supplier (plans/research/bills.md "Deleted bills"):
 * the goods, the refund (cash, khata or exchange credit) and the books are undone by new rows,
 * and the return is kept with who and why. The bill's items can then be returned again.
 */
export async function voidReturn(
  db: DbClient,
  ctx: DeleteContext,
  kind: ReturnKind,
  returnId: string,
  rawWhy: DeleteReasonInput,
) {
  const why = deleteReasonSchema.parse(rawWhy);
  const { refType, stockReason, moneyReason } = RETURNS[kind];
  return withTransaction(db, async (tx) => {
    const ret = await findReturn(tx, ctx.businessId, kind, returnId);
    const { blocked } = await checkReturn(tx, ctx, kind, ret);
    if (blocked) throw new Error(blocked);
    const voidedAt = now();
    await reverseDocument(tx, ctx.businessId, { refType, refId: returnId, stockReason, moneyReason, at: voidedAt });
    await recordDeletion(tx, ctx, kind === "sale" ? "sale_return" : "purchase_return", returnId, why);
    return kind === "sale"
      ? updateRow(tx, saleReturns, returnId, { voidedAt })
      : updateRow(tx, purchaseReturns, returnId, { voidedAt });
  });
}
