import { and, eq } from "drizzle-orm";
import {
  purchaseReturns,
  purchaseReturnItems,
  purchaseItems,
  items,
  parties,
  ledgerEvents,
  accountLedger,
  type DbClient,
  type PurchaseReturn,
} from "@business-suite/db";
import { formatMoney, toPaisa } from "@business-suite/types";
import { createPurchaseReturnSchema, type CreatePurchaseReturnInput } from "../validation/purchase-return.schema";
import { recordStockOut } from "../inventory/batches";
import { stockAt } from "../inventory/service-items";
import { nextDocumentNumber } from "../numbering/next-document-number";
import { getReturnablePurchase } from "./get-returnable-purchase";
import { lineShare } from "./line-share";
import { taxInsideAmounts } from "../tax/tax-types";
import { postJournal } from "../books/post-journal";
import { withTransaction, insertRow } from "../lib/db";
import { markRemade } from "../deletions/deletions";
import { assertQtyFitsUnits } from "../inventory/qty-rules";
import { roundQty } from "../inventory/unit-decimals";

export interface CreatePurchaseReturnContext {
  businessId: string;
  branchId?: string;
  /** Without a purchase, goods leave this warehouse (with one: the purchase's warehouse). */
  warehouseId: string;
  /** Cash from the supplier goes into this account. */
  cashAccountId: string;
  createdBy?: string;
}

/**
 * Posts a purchase return (debit note) in one transaction (plans/research/purchase-returns.md):
 * goods leave at the purchase rate (ERPNext rule) without the input tax, which is reversed
 * instead (it can't be claimed on goods sent back), never more than bought or than is on the
 * shelf, and the money comes back as cash (capped at what was paid) or as less owed on the
 * supplier's khata. Effects are new ledger rows with refType "purchase_return".
 */
export async function createPurchaseReturn(
  db: DbClient,
  ctx: CreatePurchaseReturnContext,
  rawInput: CreatePurchaseReturnInput,
): Promise<PurchaseReturn> {
  const input = createPurchaseReturnSchema.parse(rawInput);

  return withTransaction(db, async (tx) => {
    let partyId: string | null;
    let warehouseId = ctx.warehouseId;
    let cashCap = Number.POSITIVE_INFINITY;
    let prepared: { purchaseItemId: string | null; itemId: string; itemName: string; qty: number; amount: number; tax: number }[];

    if (input.purchaseId) {
      const purchase = await getReturnablePurchase(tx, ctx.businessId, input.purchaseId);
      if (!purchase) throw new Error("Purchase not found.");
      partyId = purchase.partyId;
      warehouseId = purchase.warehouseId ?? ctx.warehouseId;
      cashCap = purchase.cashRefundCap;
      const linesById = new Map(purchase.lines.map((l) => [l.purchaseItemId, l]));
      const seen = new Set<string>();
      prepared = input.lines.map((line) => {
        const bought = linesById.get(line.purchaseItemId!);
        if (!bought) throw new Error("That item isn't on this purchase.");
        if (seen.has(bought.purchaseItemId)) throw new Error(`${bought.itemName} is listed twice.`);
        seen.add(bought.purchaseItemId);
        if (line.qty > bought.remainingQty)
          throw new Error(`Only ${bought.remainingQty} of ${bought.itemName} can still be returned.`);
        const taken = { lineQty: bought.boughtQty, returnedQty: bought.returnedQty, qty: line.qty };
        return {
          purchaseItemId: bought.purchaseItemId,
          itemId: bought.itemId,
          itemName: bought.itemName,
          qty: line.qty,
          amount: lineShare({ ...taken, lineAmount: bought.lineTotal, returnedAmount: bought.returnedAmount }),
          tax: lineShare({ ...taken, lineAmount: bought.lineTax, returnedAmount: bought.returnedTax }),
        };
      });
    } else {
      partyId = input.partyId ?? null;
      if (partyId) {
        const party = (
          await tx
            .select({ id: parties.id })
            .from(parties)
            .where(and(eq(parties.id, partyId), eq(parties.businessId, ctx.businessId)))
        )[0];
        if (!party) throw new Error("Supplier not found.");
      }
      prepared = [];
      for (const line of input.lines) {
        const item = (
          await tx
            .select({ id: items.id, name: items.name })
            .from(items)
            .where(and(eq(items.id, line.itemId!), eq(items.businessId, ctx.businessId)))
        )[0];
        if (!item) throw new Error("Item not found.");
        prepared.push({
          purchaseItemId: null,
          itemId: item.id,
          itemName: item.name,
          qty: line.qty,
          amount: toPaisa(line.qty * line.unitCost!),
          tax: 0,
        });
      }
      const taxes = await taxInsideAmounts(tx, ctx.businessId, prepared);
      prepared.forEach((l, i) => (l.tax = taxes[i]!));
    }

    await assertQtyFitsUnits(tx, ctx.businessId, prepared);
    // Only what's physically in that warehouse can go back to the supplier.
    const wanted = new Map<string, { name: string; qty: number }>();
    for (const l of prepared) wanted.set(l.itemId, { name: l.itemName, qty: roundQty((wanted.get(l.itemId)?.qty ?? 0) + l.qty) });
    const stock = await stockAt(tx, ctx.businessId, warehouseId, [...wanted.keys()]);
    for (const [itemId, { name, qty }] of wanted) {
      const onHand = stock.get(itemId) ?? 0;
      if (qty > onHand)
        throw new Error(`Only ${Math.max(0, onHand)} of ${name} in stock, so ${qty} can't go back to the supplier.`);
    }

    const total = prepared.reduce((sum, l) => sum + l.amount, 0);
    if (input.refundMethod === "khata" && !partyId) {
      throw new Error("Choose a supplier to take it off their khata, or take the money back in cash.");
    }
    if (input.refundMethod === "cash" && total > cashCap) {
      throw new Error(
        cashCap > 0
          ? `Only ${formatMoney(cashCap)} was paid on this purchase, so at most that can come back in cash. Put the rest on the khata.`
          : "Nothing was paid on this purchase yet, so take it off the supplier's khata instead of cash.",
      );
    }

    const purchaseReturn = await insertRow(tx, purchaseReturns, {
      businessId: ctx.businessId,
      branchId: ctx.branchId,
      warehouseId,
      returnNumber: await nextDocumentNumber(tx, { businessId: ctx.businessId, docType: "purchase_return" }),
      purchaseId: input.purchaseId ?? null,
      partyId,
      date: input.date,
      total,
      tax: prepared.reduce((sum, l) => sum + l.tax, 0),
      refundMethod: input.refundMethod,
      accountId: input.refundMethod === "cash" ? ctx.cashAccountId : null,
      reason: input.reason || null,
      createdBy: ctx.createdBy,
    });
    if (input.remadeFromId) await markRemade(tx, ctx.businessId, "purchase_return", input.remadeFromId, purchaseReturn.id);

    for (const [position, line] of prepared.entries()) {
      await tx.insert(purchaseReturnItems).values({
        returnId: purchaseReturn.id,
        position,
        purchaseItemId: line.purchaseItemId,
        itemId: line.itemId,
        qty: line.qty,
        amount: line.amount,
        tax: line.tax,
      });
      // Leaves at the purchase rate (ERPNext rule): takes back exactly what it added in value
      // (the purchase left the claimable tax out of the stock's cost, so this does too).
      // Goes back from the batch it was bought in (expired or not: that is what goes back to the
      // supplier); without a bill, from the batch that expires first.
      const [bought] = line.purchaseItemId
        ? await tx.select({ batchId: purchaseItems.batchId }).from(purchaseItems).where(eq(purchaseItems.id, line.purchaseItemId))
        : [];
      await recordStockOut(tx, {
        businessId: ctx.businessId,
        warehouseId,
        itemId: line.itemId,
        changeQty: -line.qty,
        reason: "purchase_return",
        refType: "purchase_return",
        refId: purchaseReturn.id,
        knownValue: line.amount - line.tax,
        at: input.date,
        chosenBatchId: bought ? bought.batchId : undefined,
        anyBatch: true,
      });
    }

    if (input.refundMethod === "cash" && total > 0) {
      await tx.insert(accountLedger).values({
        businessId: ctx.businessId,
        accountId: ctx.cashAccountId,
        amountDelta: total,
        reason: "Purchase return refund",
        refType: "purchase_return",
        refId: purchaseReturn.id,
        createdAt: purchaseReturn.date,
      });
    }
    if (input.refundMethod === "khata" && partyId && total > 0) {
      // Positive = we owe the supplier less (above zero, they owe us).
      await tx.insert(ledgerEvents).values({
        businessId: ctx.businessId,
        partyId,
        amountDelta: total,
        refType: "purchase_return",
        refId: purchaseReturn.id,
      });
    }

    // The books: stock out at its value without tax; the tax claimed on it is given back.
    await postJournal(tx, {
      businessId: ctx.businessId,
      date: purchaseReturn.date,
      refType: "purchase_return",
      refId: purchaseReturn.id,
      createdBy: ctx.createdBy,
      fromLedgers: [{ refType: "purchase_return", refIds: [purchaseReturn.id] }],
      lines: [{ account: "input_tax", amount: -purchaseReturn.tax }],
    });

    return purchaseReturn;
  });
}
