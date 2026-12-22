import { and, eq, isNull } from "drizzle-orm";
import { purchaseReturns, purchases, type DbClient, type Purchase } from "@business-suite/db";
import { deleteReasonSchema, type DeleteReasonInput } from "../validation/delete.schema";
import { withTransaction, updateRow, type Db } from "../lib/db";
import { recordDeletion, refuseIfClosed, refuseOtherBranch, type DeleteContext } from "../deletions/deletions";
import { deleteEffects, reverseDocument, type DeleteEffects } from "../deletions/reverse-document";
import { now } from "@business-suite/types";

const ref = (purchaseId: string) => ({ refType: "purchase", refId: purchaseId });

async function findPurchase(tx: Db, businessId: string, purchaseId: string): Promise<Purchase> {
  const [purchase] = await tx
    .select()
    .from(purchases)
    .where(and(eq(purchases.id, purchaseId), eq(purchases.businessId, businessId)));
  if (!purchase) throw new Error("Purchase not found.");
  return purchase;
}

/** The refusals of plans/research/bills.md "Deleted bills"; then what the delete moves back. */
async function checkPurchase(tx: Db, ctx: DeleteContext, purchase: Purchase): Promise<DeleteEffects> {
  const refused = (blocked: string): DeleteEffects => ({ blocked, belowZero: [], money: [] });
  if (purchase.voidedAt) return refused("This purchase is already deleted.");
  try {
    await refuseOtherBranch(tx, ctx, purchase.branchId, "This purchase");
    await refuseIfClosed(tx, ctx.businessId, purchase.date, "this purchase");
  } catch (e) {
    return refused((e as Error).message);
  }
  // Its return already took goods and money back; undoing the whole bill on top would count them twice.
  const [returned] = await tx
    .select({ id: purchaseReturns.id })
    .from(purchaseReturns)
    .where(
      and(
        eq(purchaseReturns.businessId, ctx.businessId),
        eq(purchaseReturns.purchaseId, purchase.id),
        isNull(purchaseReturns.voidedAt),
      ),
    )
    .limit(1);
  if (returned) return refused("This purchase has a return, so it can't be deleted.");
  return deleteEffects(tx, ctx.businessId, ref(purchase.id));
}

/** For the delete box: whether this purchase can be deleted, which stock would go below zero, and the money that comes back. */
export async function checkPurchaseDelete(db: DbClient, ctx: DeleteContext, purchaseId: string): Promise<DeleteEffects> {
  return checkPurchase(db, ctx, await findPurchase(db, ctx.businessId, purchaseId));
}

/**
 * Delete a purchase (plans/research/bills.md "Deleted bills"): every effect reversed by new rows —
 * the stock it added goes back out at the value it came in at, the supplier's khata and any money
 * paid on it are undone, the books mirrored — and the bill is kept with who and why.
 * The item's last purchase price stays as it is (it may have changed since).
 */
export async function voidPurchase(db: DbClient, ctx: DeleteContext, purchaseId: string, rawWhy: DeleteReasonInput) {
  const why = deleteReasonSchema.parse(rawWhy);
  return withTransaction(db, async (tx) => {
    const purchase = await findPurchase(tx, ctx.businessId, purchaseId);
    const { blocked } = await checkPurchase(tx, ctx, purchase);
    if (blocked) throw new Error(blocked);
    const voidedAt = now();
    // What was owed for it, and what was paid on it when it was entered.
    await reverseDocument(tx, ctx.businessId, {
      ...ref(purchaseId),
      khataRefTypes: ["purchase", "payment"],
      stockReason: "purchase_void",
      moneyReason: "Purchase deleted",
      at: voidedAt,
    });
    await recordDeletion(tx, ctx, "purchase", purchaseId, why);
    return updateRow(tx, purchases, purchaseId, { voidedAt });
  });
}
