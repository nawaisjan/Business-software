import { and, eq } from "drizzle-orm";
import {
  saleReturns,
  saleReturnItems,
  items,
  parties,
  ledgerEvents,
  accountLedger,
  type DbClient,
  type SaleReturn,
} from "@business-suite/db";
import { formatMoney, toPaisa } from "@business-suite/types";
import { createSaleReturnSchema, type CreateSaleReturnInput } from "../validation/sale-return.schema";
import { recordStockBack } from "../inventory/batches";
import { nextDocumentNumber } from "../numbering/next-document-number";
import { getReturnableSale } from "./get-returnable-sale";
import { lineShare } from "./line-share";
import { taxInsideAmounts } from "../tax/tax-types";
import { postJournal } from "../books/post-journal";
import { withTransaction, insertRow } from "../lib/db";
import { markRemade } from "../deletions/deletions";
import { serviceItemIds } from "../inventory/service-items";
import { assertQtyFitsUnits } from "../inventory/qty-rules";

export interface CreateSaleReturnContext {
  businessId: string;
  branchId?: string;
  /** Restocked goods go back into this warehouse. */
  warehouseId: string;
  /** Cash refunds come out of this account. */
  cashAccountId: string;
  createdBy?: string;
  /** Returns without the bill need their own permission (checked by the caller). */
  allowWithoutReceipt: boolean;
}

interface PreparedLine {
  saleItemId: string | null;
  itemId: string;
  qty: number;
  refund: number;
  /** Sales tax inside the refund. */
  tax: number;
  /** Further tax inside the refund. */
  furtherTax: number;
  restock: boolean;
  costTotal: number | null;
}

/**
 * Posts a sale return (credit note) in one transaction (plans/research/sale-returns.md):
 * - each line refunds its share of what the customer paid, never more than is left, and
 *   gives back the same share of the sales tax that line charged;
 * - restocked units go back into stock at the cost they went out at (damaged ones don't);
 * - the money goes back as cash (capped at what was paid on the sale) or onto the khata.
 * Nothing is edited: the effects are new ledger rows with refType "sale_return".
 */
export async function createSaleReturn(
  db: DbClient,
  ctx: CreateSaleReturnContext,
  rawInput: CreateSaleReturnInput,
): Promise<SaleReturn> {
  const input = createSaleReturnSchema.parse(rawInput);
  if (!input.saleId && !ctx.allowWithoutReceipt) {
    throw new Error("Returns without the bill need the owner's permission.");
  }

  return withTransaction(db, async (tx) => {
    let partyId: string | null;
    let prepared: PreparedLine[];
    let cashCap = Number.POSITIVE_INFINITY;
    let advanceTax = 0;

    if (input.saleId) {
      const sale = await getReturnableSale(tx, ctx.businessId, input.saleId);
      if (!sale) throw new Error("Sale not found.");
      partyId = sale.partyId;
      cashCap = sale.cashRefundCap;
      // Advance income tax (s.236H) comes back with the goods, in proportion to them; worked out on
      // the running total so several returns add up to exactly the sale's.
      if (sale.advanceTax > 0) {
        const goods = sale.lines.reduce((sum, l) => sum + l.billAmount, 0);
        const back = sale.lines.reduce((sum, l) => sum + l.refundedAmount, 0);
        const now = input.lines.reduce((sum, line) => {
          const sold = sale.lines.find((l) => l.saleItemId === line.saleItemId);
          if (!sold) return sum;
          const taken = { lineQty: sold.soldQty, returnedQty: sold.returnedQty, qty: line.qty };
          return sum + lineShare({ ...taken, lineAmount: sold.billAmount, returnedAmount: sold.refundedAmount });
        }, 0);
        advanceTax = goods > 0 ? Math.round((sale.advanceTax * (back + now)) / goods) - sale.advanceTaxReturned : 0;
        advanceTax = Math.max(0, Math.min(advanceTax, sale.advanceTax - sale.advanceTaxReturned));
      }
      const linesById = new Map(sale.lines.map((l) => [l.saleItemId, l]));
      const seen = new Set<string>();

      prepared = input.lines.map((line) => {
        const sold = linesById.get(line.saleItemId!);
        if (!sold) throw new Error("That item isn't on this sale.");
        if (seen.has(sold.saleItemId)) throw new Error(`${sold.itemName} is listed twice.`);
        seen.add(sold.saleItemId);
        if (line.qty > sold.remainingQty) {
          throw new Error(`Only ${sold.remainingQty} of ${sold.itemName} can still be returned.`);
        }
        const taken = { lineQty: sold.soldQty, returnedQty: sold.returnedQty, qty: line.qty };
        return {
          saleItemId: sold.saleItemId,
          itemId: sold.itemId,
          qty: line.qty,
          refund: lineShare({ ...taken, lineAmount: sold.billAmount, returnedAmount: sold.refundedAmount }),
          tax: lineShare({ ...taken, lineAmount: sold.lineTax, returnedAmount: sold.returnedTax }),
          furtherTax: lineShare({ ...taken, lineAmount: sold.lineFurtherTax, returnedAmount: sold.returnedFurtherTax }),
          restock: line.restock,
          costTotal:
            sold.costTotal == null
              ? null
              : lineShare({ ...taken, lineAmount: sold.costTotal, returnedAmount: sold.returnedCost }),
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
        if (!party) throw new Error("Customer not found.");
      }
      prepared = [];
      for (const line of input.lines) {
        const item = (
          await tx
            .select({ id: items.id })
            .from(items)
            .where(and(eq(items.id, line.itemId!), eq(items.businessId, ctx.businessId)))
        )[0];
        if (!item) throw new Error("Item not found.");
        // Without a bill there's no recorded cost: restocked units come back at today's average.
        prepared.push({
          saleItemId: null,
          itemId: item.id,
          qty: line.qty,
          refund: toPaisa(line.qty * line.unitRefund!),
          tax: 0,
          furtherTax: 0,
          restock: line.restock,
          costTotal: null,
        });
      }
      const taxes = await taxInsideAmounts(
        tx,
        ctx.businessId,
        prepared.map((l) => ({ itemId: l.itemId, amount: l.refund })),
      );
      prepared.forEach((l, i) => (l.tax = taxes[i]!));
    }

    await assertQtyFitsUnits(tx, ctx.businessId, prepared);
    const total = prepared.reduce((sum, l) => sum + l.refund, 0) + advanceTax;
    if (input.refundMethod === "khata" && !partyId) {
      throw new Error("Choose a customer to give the refund on their khata, or refund in cash.");
    }
    if (input.refundMethod === "cash" && total > cashCap) {
      throw new Error(
        cashCap > 0
          ? `Only ${formatMoney(cashCap)} was paid on this sale, so at most that can be refunded in cash. Refund the rest to the khata.`
          : "Nothing was paid on this sale yet, so refund it to the customer's khata instead of cash.",
      );
    }

    const saleReturn = await insertRow(tx, saleReturns, {
      businessId: ctx.businessId,
      branchId: ctx.branchId,
      warehouseId: ctx.warehouseId,
      returnNumber: await nextDocumentNumber(tx, { businessId: ctx.businessId, docType: "sale_return" }),
      saleId: input.saleId ?? null,
      partyId,
      date: input.date,
      total,
      tax: prepared.reduce((sum, l) => sum + l.tax, 0),
      furtherTax: prepared.reduce((sum, l) => sum + l.furtherTax, 0),
      advanceTax,
      refundMethod: input.refundMethod,
      accountId: input.refundMethod === "cash" ? ctx.cashAccountId : null,
      reason: input.reason || null,
      createdBy: ctx.createdBy,
    });
    if (input.remadeFromId) await markRemade(tx, ctx.businessId, "sale_return", input.remadeFromId, saleReturn.id);

    let restockedValue = 0;
    const services = await serviceItemIds(
      tx,
      ctx.businessId,
      prepared.map((l) => l.itemId),
    );
    for (const [position, line] of prepared.entries()) {
      let costTotal = line.costTotal;
      // A service has no stock to go back to: money back only.
      const restock = line.restock && !services.has(line.itemId);
      if (restock) {
        // Back on the shelf at the cost it left with (the purchase path blends it into the
        // average); unknown cost → current average, recorded so profit can reverse it.
        const movement = await recordStockBack(tx, {
          businessId: ctx.businessId,
          warehouseId: ctx.warehouseId,
          itemId: line.itemId,
          changeQty: line.qty,
          reason: "sale_return",
          refType: "sale_return",
          refId: saleReturn.id,
          knownValue: line.costTotal ?? undefined,
          // Back into the batches it was sold from.
          saleId: input.saleId ?? null,
        });
        costTotal = line.costTotal ?? (movement.valueDelta || null);
        restockedValue += movement.valueDelta;
      }
      await tx.insert(saleReturnItems).values({
        returnId: saleReturn.id,
        position,
        saleItemId: line.saleItemId,
        itemId: line.itemId,
        qty: line.qty,
        refund: line.refund,
        tax: line.tax,
        furtherTax: line.furtherTax,
        restock,
        costTotal,
      });
    }

    if (input.refundMethod === "cash" && total > 0) {
      await tx.insert(accountLedger).values({
        businessId: ctx.businessId,
        accountId: ctx.cashAccountId,
        amountDelta: -total,
        reason: "Sale return refund",
        refType: "sale_return",
        refId: saleReturn.id,
        createdAt: saleReturn.date,
      });
    }
    if (input.refundMethod === "khata" && partyId && total > 0) {
      // Negative = they owe less (below zero, the shop owes them: store credit).
      await tx
        .insert(ledgerEvents)
        .values({ businessId: ctx.businessId, partyId, amountDelta: -total, refType: "sale_return", refId: saleReturn.id });
    }

    // The books: sales and tax collected come back off; restocked goods leave the cost of goods
    // sold (damaged ones stay a cost); the refund is cash, khata, or credit owed for an exchange.
    await postJournal(tx, {
      businessId: ctx.businessId,
      date: saleReturn.date,
      refType: "sale_return",
      refId: saleReturn.id,
      createdBy: ctx.createdBy,
      fromLedgers: [{ refType: "sale_return", refIds: [saleReturn.id] }],
      lines: [
        { account: "sales", amount: saleReturn.total - saleReturn.tax - saleReturn.furtherTax - saleReturn.advanceTax },
        { account: "tax_payable", amount: saleReturn.tax + saleReturn.furtherTax },
        { account: "advance_tax_payable", amount: saleReturn.advanceTax },
        { account: "cogs", amount: -restockedValue },
        { account: "customer_credit", amount: input.refundMethod === "exchange" ? -saleReturn.total : 0 },
      ],
    });

    return saleReturn;
  });
}
