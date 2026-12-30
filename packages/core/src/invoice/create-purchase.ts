import { and, eq, inArray } from "drizzle-orm";
import { linePack } from "../inventory/item-packings";
import { purchases, purchaseItems, items, ledgerEvents, accountLedger, type DbClient } from "@business-suite/db";
import { recordStockMovement } from "../costing/stock-cost";
import { batchFor, itemsNeedingBatch } from "../inventory/batches";
import { markSoldAt } from "../inventory/item-branches";
import { resolveAccount, resolveWarehouse } from "../lib/owned";
import { toPaisa } from "@business-suite/types";
import { createPurchaseSchema, type CreatePurchaseInput } from "../validation/purchase.schema";
import { withTransaction, insertRow } from "../lib/db";
import { calculateInvoiceTotals, discountInPaisa, pricedPerPack } from "./calculate-totals";
import { postJournal } from "../books/post-journal";
import { billTaxRules } from "../tax/tax-types";
import { serviceItemIds } from "../inventory/service-items";
import { checkBillDate } from "../lib/bill-date";
import { billShares } from "../returns/line-share";
import { markRemade } from "../deletions/deletions";
import { assertQtyFitsUnits } from "../inventory/qty-rules";

export interface CreatePurchaseContext {
  businessId: string;
  branchId?: string;
  warehouseId: string;
  /** Rupees already paid to the supplier at the point of purchase. */
  amountPaid?: number;
  /** Which account the amountPaid actually came out of — required whenever amountPaid > 0. */
  payingAccountId?: string;
  /** Who entered it (shown in the bill's history). */
  createdBy?: string;
}

/**
 * Same transaction shape as createSale, mirrored: stock moves IN instead of out, and
 * the ledger sign flips — a credit purchase means the business now owes the supplier,
 * which is the *negative* side of the party balance convention (see ledger-events.ts).
 */
export async function createPurchase(db: DbClient, ctx: CreatePurchaseContext, rawInput: CreatePurchaseInput) {
  const input = createPurchaseSchema.parse(rawInput);

  return withTransaction(db, async (tx) => {
    await assertQtyFitsUnits(tx, ctx.businessId, input.items);
    // Input tax per line (plans/research/sales-tax.md): the same calculation as a sale, with
    // the rules read from the database; the supplier's prices may include tax or not.
    const taxRules = await billTaxRules(
      tx,
      ctx.businessId,
      input.items.map((line) => line.itemId),
    );
    const taxMode = taxRules.mode && { pricesIncludeTax: input.pricesIncludeTax ?? taxRules.mode.pricesIncludeTax };
    const lineRules = input.items.map((line) => taxRules.ruleFor(line.itemId));
    checkBillDate(input.date);
    const linePacks: Awaited<ReturnType<typeof linePack>>[] = [];
    for (const line of input.items) linePacks.push(await linePack(tx, ctx.businessId, line.itemId, line.packingId));
    const totals = calculateInvoiceTotals(
      input.items.map((line, i) => ({
        ...pricedPerPack(line.qty, line.unitCost, linePacks[i]!.unitFactor),
        tax: lineRules[i],
        discount: discountInPaisa(line),
      })),
      discountInPaisa(input),
      taxMode,
      input.charges ? toPaisa(input.charges) : 0,
    );
    const total = totals.total;
    // Cartage and freight are part of what the stock cost: spread over the lines by value (by
    // quantity when every line is free), in whole paisa that add up exactly.
    const values = totals.lines.map((l) => l.taxable);
    const weights = values.some((v) => v > 0) ? values : input.items.map((l) => l.qty);
    const chargeShares = billShares(
      weights,
      weights.reduce((a, b) => a + b, 0),
      totals.charges,
    );

    const tenderedPaisa = toPaisa(ctx.amountPaid ?? 0);
    // Without a supplier there is no khata to record what's still owed, so a purchase with
    // no supplier must be paid in full; any excess is change received back.
    if (!input.partyId && tenderedPaisa < total) {
      throw new Error("A purchase without a supplier must be paid in full. Select a supplier to buy on credit.");
    }
    const amountPaidPaisa = input.partyId ? tenderedPaisa : Math.min(tenderedPaisa, total);
    const paymentStatus = amountPaidPaisa <= 0 ? "unpaid" : amountPaidPaisa >= total ? "paid" : "partial";

    const services = await serviceItemIds(
      tx,
      ctx.businessId,
      input.items.map((l) => l.itemId),
    );
    if (services.size > 0) {
      const [name] = (
        await tx
          .select({ name: items.name })
          .from(items)
          .where(inArray(items.id, [...services]))
      ).map((r) => r.name);
      throw new Error(`${name} is a service, not stock. Record what you paid for it under Expenses.`);
    }
    const warehouseId = await resolveWarehouse(tx, ctx.businessId, input.warehouseId, ctx.warehouseId);
    const payingAccountId = await resolveAccount(tx, ctx.businessId, input.payingAccountId, ctx.payingAccountId, ctx.branchId);
    const purchase = await insertRow(tx, purchases, {
      businessId: ctx.businessId,
      branchId: ctx.branchId,
      warehouseId,
      billNumber: input.billNumber,
      partyId: input.partyId,
      date: input.date,
      total,
      tax: totals.taxAmount,
      discount: totals.discountAmount,
      charges: totals.charges,
      chargesLabel: totals.charges > 0 ? input.chargesLabel || null : null,
      notes: input.notes || null,
      pricesIncludeTax: taxMode?.pricesIncludeTax ?? null,
      paymentStatus,
      createdBy: ctx.createdBy,
    });

    await markSoldAt(
      tx,
      ctx.businessId,
      warehouseId,
      input.items.map((l) => l.itemId),
    );
    let costCorrection = 0;
    const needBatch = await itemsNeedingBatch(
      tx,
      ctx.businessId,
      input.items.map((l) => l.itemId),
    );
    for (const [position, line] of input.items.entries()) {
      const lineTotals = totals.lines[position]!;
      const batchId = await batchFor(tx, ctx.businessId, line.itemId, needBatch, line.batch);
      await tx.insert(purchaseItems).values({
        purchaseId: purchase.id,
        batchId,
        position,
        itemId: line.itemId,
        description: line.description || null,
        qty: line.qty,
        ...linePacks[position]!,
        unitCost: toPaisa(line.unitCost),
        lineTotal: lineTotals.lineTotal,
        itemDiscount: lineTotals.itemDiscount,
        taxRate: lineRules[position]?.rate ?? null,
        taxKind: lineRules[position]?.kind ?? null,
        tax: lineTotals.tax,
        amount: lineTotals.amount,
      });

      // Stock always moves in on a purchase, regardless of payment status — the goods
      // arrived whether or not the supplier's been paid yet. What was paid, less the input
      // tax the shop claims back, plus its share of the extra charges, feeds the item's weighted average cost.
      const stockValue = lineTotals.taxable + chargeShares[position]!;
      const movement = await recordStockMovement(tx, {
        businessId: ctx.businessId,
        warehouseId,
        itemId: line.itemId,
        changeQty: line.qty,
        reason: "purchase",
        refType: "purchase",
        refId: purchase.id,
        knownValue: stockValue,
        batchId,
      });
      // Arriving into negative or unvalued stock restarts the average, so the stock value
      // moves by more or less than the bill: the gap corrects the cost of goods already sold.
      costCorrection += stockValue - movement.valueDelta;

      // The latest price paid becomes the item's purchase price (the default on the next
      // purchase and the fallback cost when there's no average). Free (0) lines don't.
      if (line.unitCost > 0) {
        await tx
          .update(items)
          .set({ purchasePrice: toPaisa(line.unitCost) })
          .where(and(eq(items.id, line.itemId), eq(items.businessId, ctx.businessId)));
      }
    }

    if (input.partyId) {
      // The full purchase amount is now owed to the supplier (negative = business owes them)...
      await tx.insert(ledgerEvents).values({
        businessId: ctx.businessId,
        partyId: input.partyId,
        amountDelta: -total,
        refType: "purchase",
        refId: purchase.id,
      });

      // ...and whatever was paid immediately reduces that.
      if (amountPaidPaisa > 0) {
        await tx.insert(ledgerEvents).values({
          businessId: ctx.businessId,
          partyId: input.partyId,
          amountDelta: amountPaidPaisa,
          refType: "payment",
          refId: purchase.id,
        });
      }
    }

    // Cash actually left an account regardless of whether a supplier was on the bill.
    if (amountPaidPaisa > 0) {
      if (!payingAccountId) {
        throw new Error("payingAccountId is required when amountPaid > 0");
      }
      await tx.insert(accountLedger).values({
        businessId: ctx.businessId,
        accountId: payingAccountId,
        amountDelta: -amountPaidPaisa,
        reason: "Purchase payment made",
        refType: "purchase",
        refId: purchase.id,
        createdAt: purchase.date,
      });
    }

    // The books: stock at its value without claimable tax, the tax to claim back, what's owed and paid.
    await postJournal(tx, {
      businessId: ctx.businessId,
      date: purchase.date,
      refType: "purchase",
      refId: purchase.id,
      createdBy: ctx.createdBy,
      fromLedgers: [
        { refType: "purchase", refIds: [purchase.id] },
        { refType: "payment", refIds: [purchase.id] },
      ],
      lines: [
        { account: "input_tax", amount: purchase.tax },
        { account: "cogs", amount: costCorrection },
      ],
    });

    if (input.remadeFromId) await markRemade(tx, ctx.businessId, "purchase", input.remadeFromId, purchase.id);
    return purchase;
  });
}
