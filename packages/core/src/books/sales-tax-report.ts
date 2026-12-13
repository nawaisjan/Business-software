import { and, asc, eq, gte, isNotNull, lte, not, or, sql, type AnyColumn } from "drizzle-orm";
import {
  items,
  journalLines,
  ledgerAccounts,
  parties,
  purchaseItems,
  purchaseReturnItems,
  purchaseReturns,
  purchases,
  saleItems,
  saleReturnItems,
  saleReturns,
  sales,
  type DbClient,
} from "@business-suite/db";
import type { TaxKind } from "@business-suite/types";
import { billTaxSummary, type TaxSummaryRow } from "../invoice/calculate-totals";
import { checkPeriods, type Period } from "./statements";
import { booksUndoneOn } from "./post-journal";

/**
 * The sales tax report and its registers (plans/research/sales-tax.md, step 6a). Built from the
 * bill lines the way the books post them, so the figures match the books for any period:
 * - a sale counts on its date; a void undoes it on the day of the void (an earlier month's
 *   return stays as filed); a sale made and voided inside the period drops out;
 * - credit notes (sale returns) and debit notes (purchase returns) count on their own date, at
 *   the original line's rate, as minus lines.
 * Only bills that charged sales tax per line are listed (with their exempt and taxed-before lines).
 */

export const TAX_REGISTERS = ["sales", "purchases"] as const;
export type TaxRegister = (typeof TAX_REGISTERS)[number];

export type TaxDocument = "invoice" | "void" | "creditNote" | "purchase" | "debitNote";

export interface TaxRegisterLine {
  date: number;
  document: TaxDocument;
  /** Our bill or note number; a purchase shows the supplier's bill number. */
  number: string | null;
  partyName: string | null;
  partyTaxId: string | null;
  itemName: string;
  /** Minus on voids and returns. */
  qty: number;
  /** Value without the tax (paisa); minus on voids and returns. */
  value: number;
  rate: number | null;
  kind: TaxKind | null;
  tax: number;
  /** Further tax on a sale to an unregistered buyer (paisa); 0 on purchases. */
  furtherTax: number;
}

export interface SalesTaxReport {
  /** Sales per rate after voids and credit notes. */
  output: TaxSummaryRow[];
  /** Purchases per rate after debit notes. */
  input: TaxSummaryRow[];
  outputTax: number;
  /** Further tax charged to unregistered buyers; paid in full, input tax never comes off it. */
  furtherTax: number;
  inputTax: number;
  /** Input tax set off this period: at most 90% of the output tax (Sales Tax Act s.8B); minus when debit notes outweigh purchases. */
  claimable: number;
  /** The cap: the share of output tax input tax may set off. */
  capPercent: number;
  /** Input tax left over for later months. */
  carriedForward: number;
  /** Output tax plus further tax, minus what's claimed; minus = nothing to pay. */
  toPay: number;
  /** From the books: "Sales tax collected" (output tax plus further tax) and "Sales tax paid on purchases". */
  books: { outputTax: number; inputTax: number };
}

/** Most registered businesses may set off input tax up to 90% of their output tax (s.8B(1)). */
export const INPUT_TAX_CAP_PERCENT = 90;
export const TAX_REGISTER_LIMIT = 5000;

const checkPeriod = (p: Period) => checkPeriods([p]);
const within = (column: Parameters<typeof gte>[0], p: Period) => and(gte(column, p.start), lte(column, p.end))!;
/** A document counts on its date, and back out on the day the books undid it; both inside the period nets to nothing. */
const countedOnce = (doc: { id: AnyColumn; date: AnyColumn; voidedAt: AnyColumn }, p: Period) => {
  const dated = within(doc.date, p);
  const undone = booksUndoneOn(doc);
  const voided = and(isNotNull(doc.voidedAt), sql`${undone} >= ${p.start} AND ${undone} <= ${p.end}`)!;
  return and(or(dated, voided), not(and(dated, voided)!))!;
};
/** This line is the deleted document coming back out (it was dated before the period). */
const isUndone = (l: { date: number }, p: Period) => !(l.date >= p.start && l.date <= p.end);

/** Every register line in the period, in date order. */
async function registerLines(db: DbClient, businessId: string, register: TaxRegister, p: Period): Promise<TaxRegisterLine[]> {
  return register === "sales" ? salesLines(db, businessId, p) : purchaseLines(db, businessId, p);
}

async function salesLines(db: DbClient, businessId: string, p: Period): Promise<TaxRegisterLine[]> {
  const line = {
    saleDate: sales.date,
    voidedAt: booksUndoneOn(sales),
    number: sales.invoiceNumber,
    partyName: parties.name,
    partyTaxId: parties.taxId,
    itemName: sql<string>`COALESCE(${saleItems.lineName}, ${items.name})`,
    qty: saleItems.qty,
    amount: saleItems.amount,
    rate: saleItems.taxRate,
    kind: saleItems.taxKind,
    tax: saleItems.tax,
    furtherTax: saleItems.furtherTax,
  };
  const sold = await db
    .select(line)
    .from(sales)
    .innerJoin(saleItems, eq(saleItems.saleId, sales.id))
    .innerJoin(items, eq(items.id, saleItems.itemId))
    .leftJoin(parties, eq(parties.id, sales.partyId))
    .where(and(eq(sales.businessId, businessId), isNotNull(sales.pricesIncludeTax), countedOnce(sales, p)))
    .orderBy(asc(sales.date), asc(sales.invoiceNumber), asc(saleItems.position));

  const returned = await db
    .select({
      date: saleReturns.date,
      voidedAt: booksUndoneOn(saleReturns),
      number: saleReturns.returnNumber,
      partyName: parties.name,
      partyTaxId: parties.taxId,
      itemName: sql<string>`COALESCE(${saleItems.lineName}, ${items.name})`,
      qty: saleReturnItems.qty,
      refund: saleReturnItems.refund,
      rate: saleItems.taxRate,
      kind: saleItems.taxKind,
      tax: saleReturnItems.tax,
      furtherTax: saleReturnItems.furtherTax,
    })
    .from(saleReturns)
    .innerJoin(saleReturnItems, eq(saleReturnItems.returnId, saleReturns.id))
    .innerJoin(saleItems, eq(saleItems.id, saleReturnItems.saleItemId))
    .innerJoin(items, eq(items.id, saleReturnItems.itemId))
    .leftJoin(parties, eq(parties.id, saleReturns.partyId))
    .where(and(eq(saleReturns.businessId, businessId), isNotNull(saleItems.taxKind), countedOnce(saleReturns, p)))
    .orderBy(asc(saleReturns.date), asc(saleReturns.returnNumber), asc(saleReturnItems.position));

  const lines: TaxRegisterLine[] = [
    ...sold.map((l): TaxRegisterLine => {
      const isVoid = isUndone({ date: l.saleDate }, p);
      const sign = isVoid ? -1 : 1;
      const tax = Number(l.tax);
      return {
        date: isVoid ? l.voidedAt! : l.saleDate,
        document: isVoid ? "void" : "invoice",
        number: l.number,
        partyName: l.partyName,
        partyTaxId: l.partyTaxId,
        itemName: l.itemName,
        qty: sign * l.qty,
        value: sign * (Number(l.amount ?? 0) - tax - l.furtherTax) || 0,
        rate: l.rate,
        kind: l.kind,
        tax: sign * tax || 0,
        furtherTax: sign * l.furtherTax || 0,
      };
    }),
    ...returned.map((l): TaxRegisterLine => {
      const sign = isUndone(l, p) ? 1 : -1;
      return {
        date: isUndone(l, p) ? l.voidedAt! : l.date,
        document: isUndone(l, p) ? "void" : "creditNote",
        number: l.number,
        partyName: l.partyName,
        partyTaxId: l.partyTaxId,
        itemName: l.itemName,
        qty: sign * l.qty,
        value: sign * (l.refund - l.tax - l.furtherTax) || 0,
        rate: l.rate,
        kind: l.kind,
        tax: sign * l.tax || 0,
        furtherTax: sign * l.furtherTax || 0,
      };
    }),
  ];
  return lines.sort((a, b) => a.date - b.date);
}

async function purchaseLines(db: DbClient, businessId: string, p: Period): Promise<TaxRegisterLine[]> {
  const bought = await db
    .select({
      date: purchases.date,
      voidedAt: booksUndoneOn(purchases),
      number: purchases.billNumber,
      partyName: parties.name,
      partyTaxId: parties.taxId,
      itemName: items.name,
      qty: purchaseItems.qty,
      amount: purchaseItems.amount,
      rate: purchaseItems.taxRate,
      kind: purchaseItems.taxKind,
      tax: purchaseItems.tax,
    })
    .from(purchases)
    .innerJoin(purchaseItems, eq(purchaseItems.purchaseId, purchases.id))
    .innerJoin(items, eq(items.id, purchaseItems.itemId))
    .leftJoin(parties, eq(parties.id, purchases.partyId))
    .where(and(eq(purchases.businessId, businessId), isNotNull(purchases.pricesIncludeTax), countedOnce(purchases, p)))
    .orderBy(asc(purchases.date), asc(purchases.createdAt), asc(purchaseItems.position));

  const returned = await db
    .select({
      date: purchaseReturns.date,
      voidedAt: booksUndoneOn(purchaseReturns),
      number: purchaseReturns.returnNumber,
      partyName: parties.name,
      partyTaxId: parties.taxId,
      itemName: items.name,
      qty: purchaseReturnItems.qty,
      amount: purchaseReturnItems.amount,
      rate: purchaseItems.taxRate,
      kind: purchaseItems.taxKind,
      tax: purchaseReturnItems.tax,
    })
    .from(purchaseReturns)
    .innerJoin(purchaseReturnItems, eq(purchaseReturnItems.returnId, purchaseReturns.id))
    .innerJoin(purchaseItems, eq(purchaseItems.id, purchaseReturnItems.purchaseItemId))
    .innerJoin(items, eq(items.id, purchaseReturnItems.itemId))
    .leftJoin(parties, eq(parties.id, purchaseReturns.partyId))
    .where(and(eq(purchaseReturns.businessId, businessId), isNotNull(purchaseItems.taxKind), countedOnce(purchaseReturns, p)))
    .orderBy(asc(purchaseReturns.date), asc(purchaseReturns.returnNumber), asc(purchaseReturnItems.position));

  const lines: TaxRegisterLine[] = [
    ...bought.map((l): TaxRegisterLine => {
      const isVoid = isUndone(l, p);
      const sign = isVoid ? -1 : 1;
      return {
        date: isVoid ? l.voidedAt! : l.date,
        document: isVoid ? "void" : "purchase",
        number: l.number,
        partyName: l.partyName,
        partyTaxId: l.partyTaxId,
        itemName: l.itemName,
        qty: sign * l.qty,
        value: sign * (Number(l.amount ?? 0) - l.tax) || 0,
        rate: l.rate,
        kind: l.kind,
        tax: sign * l.tax || 0,
        furtherTax: 0,
      };
    }),
    ...returned.map((l): TaxRegisterLine => {
      const sign = isUndone(l, p) ? 1 : -1;
      return {
        date: isUndone(l, p) ? l.voidedAt! : l.date,
        document: isUndone(l, p) ? "void" : "debitNote",
        number: l.number,
        partyName: l.partyName,
        partyTaxId: l.partyTaxId,
        itemName: l.itemName,
        qty: sign * l.qty,
        value: sign * (l.amount - l.tax) || 0,
        rate: l.rate,
        kind: l.kind,
        tax: sign * l.tax || 0,
        furtherTax: 0,
      };
    }),
  ];
  return lines.sort((a, b) => a.date - b.date);
}

const summary = (lines: TaxRegisterLine[]) =>
  billTaxSummary(lines.map((l) => ({ rate: l.rate, kind: l.kind, taxable: l.value, tax: l.tax }))).filter(
    (r) => r.taxable !== 0 || r.tax !== 0,
  );
const taxOf = (rows: TaxSummaryRow[]) => rows.reduce((s, r) => s + r.tax, 0);

/** Output tax, input tax and what to pay FBR for a period, with the books' figures to check against. */
export async function getSalesTaxReport(db: DbClient, businessId: string, period: Period): Promise<SalesTaxReport> {
  checkPeriod(period);
  const sold = await registerLines(db, businessId, "sales", period);
  const output = summary(sold);
  const input = summary(await registerLines(db, businessId, "purchases", period));
  const outputTax = taxOf(output);
  const furtherTax = sold.reduce((s, l) => s + l.furtherTax, 0);
  const inputTax = taxOf(input);
  // Input tax returned to suppliers (debit notes) with nothing bought this period still comes off what's claimed.
  const cap = Math.floor((Math.max(0, outputTax) * INPUT_TAX_CAP_PERCENT) / 100);
  const claimable = inputTax <= 0 ? inputTax : Math.min(inputTax, cap);

  const books = await db
    .select({ role: ledgerAccounts.role, total: sql<number>`COALESCE(SUM(${journalLines.amount}), 0)` })
    .from(journalLines)
    .innerJoin(ledgerAccounts, eq(ledgerAccounts.id, journalLines.ledgerAccountId))
    .where(
      and(
        eq(journalLines.businessId, businessId),
        or(eq(ledgerAccounts.role, "tax_payable"), eq(ledgerAccounts.role, "input_tax")),
        within(journalLines.date, period),
      ),
    )
    .groupBy(ledgerAccounts.role);
  const booked = (role: string) => Number(books.find((b) => b.role === role)?.total ?? 0);

  return {
    output,
    input,
    outputTax,
    furtherTax,
    inputTax,
    claimable,
    capPercent: INPUT_TAX_CAP_PERCENT,
    carriedForward: inputTax - claimable,
    toPay: outputTax + furtherTax - claimable,
    books: { outputTax: -booked("tax_payable") || 0, inputTax: booked("input_tax") },
  };
}

/** One register's lines for the period (Annex-C for sales, Annex-A for purchases), capped at TAX_REGISTER_LIMIT. */
export async function getSalesTaxRegister(
  db: DbClient,
  businessId: string,
  query: { register: TaxRegister } & Period,
): Promise<{ lines: TaxRegisterLine[]; more: boolean }> {
  checkPeriod(query);
  if (!TAX_REGISTERS.includes(query.register)) throw new Error("That register can't be opened.");
  const lines = await registerLines(db, businessId, query.register, { start: query.start, end: query.end });
  return { lines: lines.slice(0, TAX_REGISTER_LIMIT), more: lines.length > TAX_REGISTER_LIMIT };
}
