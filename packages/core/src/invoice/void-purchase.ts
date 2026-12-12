import { and, eq, inArray, sql } from "drizzle-orm";
import {
  accountLedger,
  accounts,
  businesses,
  items,
  ledgerEvents,
  purchaseItems,
  purchaseReturns,
  purchases,
  stockLedger,
  type DbClient,
  type Purchase,
} from "@business-suite/db";
import { deleteReasonSchema, type DeleteReasonInput } from "../validation/delete.schema";
import { withTransaction, updateRow, type Db } from "../lib/db";
import { reverseJournal } from "../books/post-journal";
import { recordDeletion, refuseIfClosed, refuseOtherBranch, type DeleteContext } from "../deletions/deletions";
import { stockAt } from "../inventory/service-items";

/** What deleting a purchase would do (shown in the delete box before anyone confirms). */
export interface PurchaseDeleteCheck {
  /** Why it can't be deleted; null when it can. */
  blocked: string | null;
  /** Items whose stock would go below zero because some of what was bought is already sold. */
  belowZero: { name: string; after: number }[];
  /** Money paid when it was entered, per account (paisa): it goes back in. */
  paid: { account: string; amount: number }[];
}

async function findPurchase(tx: Db, businessId: string, purchaseId: string): Promise<Purchase> {
  const [purchase] = await tx
    .select()
    .from(purchases)
    .where(and(eq(purchases.id, purchaseId), eq(purchases.businessId, businessId)));
  if (!purchase) throw new Error("Purchase not found.");
  return purchase;
}

/** The refusals of plans/research/bills.md "Deleted bills", plus stock that was already sold (the shop's below-zero setting decides). */
async function checkPurchase(tx: Db, ctx: DeleteContext, purchase: Purchase): Promise<PurchaseDeleteCheck> {
  try {
    if (purchase.voidedAt) throw new Error("This purchase is already deleted.");
    await refuseOtherBranch(tx, ctx, purchase.branchId, "This purchase");
    await refuseIfClosed(tx, ctx.businessId, purchase.date, "this purchase");
    // Its return already took goods and money back; undoing the whole bill on top would count them twice.
    const [returned] = await tx
      .select({ id: purchaseReturns.id })
      .from(purchaseReturns)
      .where(and(eq(purchaseReturns.businessId, ctx.businessId), eq(purchaseReturns.purchaseId, purchase.id)))
      .limit(1);
    if (returned) throw new Error("This purchase has a return, so it can't be deleted.");
  } catch (e) {
    return { blocked: (e as Error).message, belowZero: [], paid: [] };
  }

  const lines = await tx
    .select({ itemId: purchaseItems.itemId, qty: purchaseItems.qty, name: items.name })
    .from(purchaseItems)
    .innerJoin(items, eq(items.id, purchaseItems.itemId))
    .where(eq(purchaseItems.purchaseId, purchase.id));
  const bought = new Map<string, { name: string; qty: number }>();
  for (const l of lines) bought.set(l.itemId, { name: l.name, qty: (bought.get(l.itemId)?.qty ?? 0) + l.qty });
  const onHand = purchase.warehouseId ? await stockAt(tx, ctx.businessId, purchase.warehouseId, [...bought.keys()]) : new Map();
  const belowZero = [...bought.entries()]
    .map(([itemId, { name, qty }]) => ({ name, have: onHand.get(itemId) ?? 0, qty }))
    .filter((l) => l.qty > l.have);
  const paid = (
    await tx
      .select({ account: accounts.name, amount: sql<number>`-SUM(${accountLedger.amountDelta})` })
      .from(accountLedger)
      .innerJoin(accounts, eq(accounts.id, accountLedger.accountId))
      .where(
        and(
          eq(accountLedger.businessId, ctx.businessId),
          eq(accountLedger.refType, "purchase"),
          eq(accountLedger.refId, purchase.id),
        ),
      )
      .groupBy(accounts.name)
  ).map((r) => ({ account: r.account, amount: Number(r.amount) }));
  if (belowZero.length === 0) return { blocked: null, belowZero: [], paid };

  const [shop] = await tx.select({ on: businesses.stopSaleBelowZero }).from(businesses).where(eq(businesses.id, ctx.businessId));
  if (shop?.on) {
    const first = belowZero[0]!;
    return {
      blocked: `${first.name}: only ${Math.max(0, first.have)} left, but this purchase added ${first.qty} (some were sold). Add stock first, or turn off "Stop sale when stock would go below zero" in Settings → Items.`,
      belowZero: [],
      paid: [],
    };
  }
  return { blocked: null, belowZero: belowZero.map((l) => ({ name: l.name, after: l.have - l.qty })), paid };
}

/** For the delete box: whether this purchase can be deleted, and which stock would go below zero. */
export async function checkPurchaseDelete(db: DbClient, ctx: DeleteContext, purchaseId: string): Promise<PurchaseDeleteCheck> {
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

    const stockRows = await tx
      .select()
      .from(stockLedger)
      .where(
        and(eq(stockLedger.businessId, ctx.businessId), eq(stockLedger.refType, "purchase"), eq(stockLedger.refId, purchaseId)),
      );
    for (const entry of stockRows) {
      await tx.insert(stockLedger).values({
        businessId: ctx.businessId,
        warehouseId: entry.warehouseId,
        itemId: entry.itemId,
        changeQty: -entry.changeQty,
        // Takes back exactly the value it added (as a return to the supplier does).
        valueDelta: -entry.valueDelta,
        reason: "purchase_void",
        refType: "reversal",
        refId: entry.id,
      });
    }

    // What was owed for it and what was paid on it at the time.
    const khataRows = await tx
      .select()
      .from(ledgerEvents)
      .where(
        and(
          eq(ledgerEvents.businessId, ctx.businessId),
          inArray(ledgerEvents.refType, ["purchase", "payment"]),
          eq(ledgerEvents.refId, purchaseId),
        ),
      );
    for (const event of khataRows) {
      await tx.insert(ledgerEvents).values({
        businessId: ctx.businessId,
        partyId: event.partyId,
        amountDelta: -event.amountDelta,
        refType: "reversal",
        refId: event.id,
      });
    }

    const moneyRows = await tx
      .select()
      .from(accountLedger)
      .where(
        and(
          eq(accountLedger.businessId, ctx.businessId),
          eq(accountLedger.refType, "purchase"),
          eq(accountLedger.refId, purchaseId),
        ),
      );
    for (const entry of moneyRows) {
      await tx.insert(accountLedger).values({
        businessId: ctx.businessId,
        accountId: entry.accountId,
        amountDelta: -entry.amountDelta,
        reason: "Purchase deleted",
        refType: "reversal",
        refId: entry.id,
      });
    }

    const voidedAt = Date.now();
    await reverseJournal(tx, { businessId: ctx.businessId, date: voidedAt, refTypes: ["purchase"], refId: purchaseId });
    await recordDeletion(tx, ctx, "purchase", purchaseId, why);
    return updateRow(tx, purchases, purchaseId, { voidedAt });
  });
}
