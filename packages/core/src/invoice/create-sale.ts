import { and, eq } from "drizzle-orm";
import { linePack } from "../inventory/item-packings";
import { sales, saleItems, saleReturns, ledgerEvents, accountLedger, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { createSaleSchema, type CreateSaleInput } from "../validation/sale.schema";
import { calculateInvoiceTotals, discountInPaisa, pricedPerPack } from "./calculate-totals";
import { nextDocumentNumber } from "../numbering/next-document-number";
import { recordStockOut } from "../inventory/batches";
import { settleSalePayment } from "./settle-sale-payment";
import { resolveWarehouse } from "../lib/owned";
import { withTransaction, insertRow, type Db } from "../lib/db";
import { postJournal } from "../books/post-journal";
import { billExtraTaxes, billTaxRules } from "../tax/tax-types";
import { checkStockFor, serviceItemIds } from "../inventory/service-items";
import { checkSoldAtBranch } from "../inventory/item-branches";
import { billDueDate, checkBillDate } from "../lib/bill-date";
import { ensureCustomItem } from "../inventory/custom-item";
import { assertQtyFitsUnits } from "../inventory/qty-rules";

export interface CreateSaleContext {
  businessId: string;
  branchId?: string;
  warehouseId: string;
  /** Normally omitted: the next number of this device's sale series is taken (A-000123).
   * Only pass one to store a number assigned elsewhere (e.g. imported history). */
  invoiceNumber?: string;
  createdBy?: string;
  /** Single-tender shorthand (rupees): same as input.payments = [{ accountId: receivingAccountId, amount }]. */
  amountReceived?: number;
  /** Which account the amountReceived actually landed in — required whenever amountReceived > 0. */
  receivingAccountId?: string;
  /** Where a leftover exchange credit is paid out (defaults to receivingAccountId). */
  cashAccountId?: string;
  /** Set by replaceSale: the bill this one replaces. */
  replacesSaleId?: string;
}

/**
 * Everything here runs inside one transaction (lib/db.ts withTransaction): the sale, its
 * lines, stock, khata and cash rows commit together or not at all. Inside it, await only
 * database calls.
 */
/** createSale's body, for use inside an existing transaction (see replaceSale). */
export async function createSaleInTx(tx: Db, ctx: CreateSaleContext, rawInput: CreateSaleInput) {
  const parsed = createSaleSchema.parse(rawInput);
  checkBillDate(parsed.date);
  await assertQtyFitsUnits(tx, ctx.businessId, parsed.items);
  // Custom lines are sold as the shop's "Other item", keeping their own name on the line.
  const lines = [];
  for (const line of parsed.items)
    lines.push({ ...line, itemId: line.itemId ?? (await ensureCustomItem(tx, ctx.businessId)), lineName: line.name ?? null });
  const input = { ...parsed, items: lines };

  const taxRules = await billTaxRules(
    tx,
    ctx.businessId,
    input.items.map((line) => line.itemId),
  );
  const lineRules = input.items.map((line) => taxRules.ruleFor(line.itemId));
  const linePacks: Awaited<ReturnType<typeof linePack>>[] = [];
  for (const line of input.items) linePacks.push(await linePack(tx, ctx.businessId, line.itemId, line.packingId));
  const totals = calculateInvoiceTotals(
    input.items.map((line, i) => ({
      ...pricedPerPack(line.qty, line.unitPrice, linePacks[i]!.unitFactor),
      tax: lineRules[i],
      discount: discountInPaisa(line),
    })),
    discountInPaisa(input),
    taxRules.mode,
    input.charges ? toPaisa(input.charges) : 0,
    await billExtraTaxes(tx, ctx.businessId, input.partyId),
  );

  if ((ctx.amountReceived ?? 0) > 0 && !ctx.receivingAccountId) {
    throw new Error("receivingAccountId is required when amountReceived > 0");
  }
  const payments =
    input.payments ??
    ((ctx.amountReceived ?? 0) > 0 ? [{ accountId: ctx.receivingAccountId!, amount: ctx.amountReceived! }] : []);
  // Tenders, change and exchange credit are all checked before anything is written.
  const payment = await settleSalePayment(tx, {
    businessId: ctx.businessId,
    branchId: ctx.branchId,
    total: totals.total,
    partyId: input.partyId,
    payments,
    exchangeReturnId: input.exchangeReturnId,
    cashAccountId: ctx.cashAccountId ?? ctx.receivingAccountId,
  });
  const paymentStatus = payment.paid <= 0 ? "unpaid" : payment.paid >= totals.total ? "paid" : "partial";

  const warehouseId = await resolveWarehouse(tx, ctx.businessId, input.warehouseId, ctx.warehouseId);
  const services = await serviceItemIds(
    tx,
    ctx.businessId,
    input.items.map((l) => l.itemId),
  );
  await checkSoldAtBranch(
    tx,
    ctx.businessId,
    ctx.branchId,
    input.items.map((l) => l.itemId),
  );
  await checkStockFor(tx, ctx.businessId, { id: warehouseId }, input.items, "bill", services);

  // A khata bill left (partly) unpaid gets a due date; a paid or walk-in bill has none.
  const dueDate =
    input.partyId && payment.paid < totals.total
      ? await billDueDate(tx, ctx.businessId, input.partyId, input.date, input.dueDate)
      : null;

  if (input.remadeFromSaleId) {
    const [deleted] = await tx
      .select({ voidedAt: sales.voidedAt })
      .from(sales)
      .where(and(eq(sales.id, input.remadeFromSaleId), eq(sales.businessId, ctx.businessId)));
    if (!deleted?.voidedAt) throw new Error("That deleted bill wasn't found.");
  }

  const sale = await insertRow(tx, sales, {
    businessId: ctx.businessId,
    branchId: ctx.branchId,
    invoiceNumber: ctx.invoiceNumber ?? (await nextDocumentNumber(tx, { businessId: ctx.businessId, docType: "sale" })),
    partyId: input.partyId,
    date: input.date,
    subtotal: totals.subtotal,
    discount: totals.discountAmount,
    tax: totals.taxAmount,
    charges: totals.charges,
    chargesLabel: totals.charges > 0 ? input.chargesLabel || null : null,
    furtherTax: totals.furtherTax,
    advanceTax: totals.advanceTax,
    dueDate,
    total: totals.total,
    pricesIncludeTax: taxRules.mode?.pricesIncludeTax ?? null,
    // A sales tax bill of a shop on FBR Digital Invoicing waits for the server to send it.
    fbrStatus: taxRules.sendsToFbr ? "pending" : null,
    paymentStatus,
    paymentMode: payment.paymentMode ?? input.paymentMode,
    channel: input.channel,
    createdBy: ctx.createdBy,
    replacesSaleId: ctx.replacesSaleId ?? null,
    remadeFromSaleId: input.remadeFromSaleId ?? null,
  });

  let cogs = 0;
  for (const [position, line] of input.items.entries()) {
    const lineTotals = totals.lines[position]!;
    // Stock always moves out on a sale, regardless of payment status — the goods left
    // the shelf whether or not the customer has paid yet. The cost they left at (weighted
    // average at this moment) is stamped on the line so profit stays historically true.
    // A service has no stock: nothing leaves the shelf and it costs nothing (the whole line is income).
    const movement = services.has(line.itemId)
      ? { valueDelta: 0, unitCost: 0, costTotal: 0 }
      : await recordStockOut(tx, {
          businessId: ctx.businessId,
          warehouseId,
          itemId: line.itemId,
          changeQty: -line.qty,
          reason: "sale",
          refType: "sale",
          refId: sale.id,
          // A medicine leaves from the batch that expires first; an expired one is never sold.
          at: input.date,
        });
    cogs -= movement.valueDelta;

    await tx.insert(saleItems).values({
      saleId: sale.id,
      position,
      itemId: line.itemId,
      lineName: line.lineName,
      description: line.description || null,
      qty: line.qty,
      ...linePacks[position]!,
      unitPrice: toPaisa(line.unitPrice),
      lineTotal: lineTotals.lineTotal,
      itemDiscount: lineTotals.itemDiscount,
      unitCost: movement.unitCost,
      costTotal: movement.costTotal,
      discount: lineTotals.discount,
      taxRate: lineRules[position]?.rate ?? null,
      taxKind: lineRules[position]?.kind ?? null,
      tax: lineTotals.tax,
      furtherTax: lineTotals.furtherTax,
      amount: lineTotals.amount,
    });
  }

  if (input.partyId) {
    // The full sale amount goes on the party's khata as receivable...
    await tx.insert(ledgerEvents).values({
      businessId: ctx.businessId,
      partyId: input.partyId,
      amountDelta: totals.total,
      refType: "sale",
      refId: sale.id,
    });

    // ...and whatever was paid now (tenders and exchange credit) comes back off it.
    if (payment.paid !== 0) {
      await tx.insert(ledgerEvents).values({
        businessId: ctx.businessId,
        partyId: input.partyId,
        amountDelta: -payment.paid,
        refType: "payment",
        refId: sale.id,
      });
    }
  }

  // Each tender lands in its own account (cash, bank, wallet) whether or not a party is on
  // the bill; a negative row is a leftover exchange credit paid out in cash.
  for (const row of payment.accountRows) {
    await tx.insert(accountLedger).values({
      businessId: ctx.businessId,
      accountId: row.accountId,
      amountDelta: row.amount,
      reason: row.amount > 0 ? "Sale payment received" : "Exchange difference paid out",
      refType: "sale",
      refId: sale.id,
      // Dated like the bill, so the cash book and the books agree.
      createdAt: sale.date,
    });
  }

  // The exchange credit is used up by this sale (released again if the sale is voided).
  if (payment.exchangeReturnId) {
    await tx.update(saleReturns).set({ exchangeSaleId: sale.id }).where(eq(saleReturns.id, payment.exchangeReturnId));
  }

  // The books: money and khata as written above, plus sales, the tax collected and the cost
  // of the goods; exchange credit used comes off what the shop owed the customer.
  await postJournal(tx, {
    businessId: ctx.businessId,
    date: sale.date,
    refType: "sale",
    refId: sale.id,
    createdBy: ctx.createdBy,
    fromLedgers: [
      { refType: "sale", refIds: [sale.id] },
      { refType: "payment", refIds: [sale.id] },
    ],
    lines: [
      { account: "customer_credit", amount: payment.credit },
      // Extra charges (delivery, packing) are sales income like the goods; the taxes are owed to FBR
      // (further tax is sales tax; advance income tax has its own account).
      { account: "sales", amount: -(totals.total - totals.taxAmount - totals.furtherTax - totals.advanceTax) },
      { account: "tax_payable", amount: -(totals.taxAmount + totals.furtherTax) },
      { account: "advance_tax_payable", amount: -totals.advanceTax },
      { account: "cogs", amount: cogs },
      // A walk-in has no khata: anything unpaid (only on old bills) is owed without a name.
      { account: "receivable", amount: input.partyId ? 0 : totals.total - payment.paid },
    ],
  });

  return sale;
}

export async function createSale(db: DbClient, ctx: CreateSaleContext, rawInput: CreateSaleInput) {
  return withTransaction(db, async (tx) => createSaleInTx(tx, ctx, rawInput));
}
