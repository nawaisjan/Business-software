import { billPaymentStatus, partyBillOwed } from "../ledger/bill-matching";
import { eq, and, asc, lte, ne, or, isNull, sql, min } from "drizzle-orm";
import type { AccountType, DeleteReason, FbrStatus, Province, TaxKind } from "@business-suite/types";
import { alias } from "drizzle-orm/sqlite-core";
import {
  sales,
  saleItems,
  saleReturns,
  parties,
  items,
  users,
  accounts,
  accountLedger,
  ledgerEvents,
  itemBatches,
  stockLedger,
  type DbClient,
} from "@business-suite/db";

export interface SaleDetailLine {
  itemId: string;
  itemName: string;
  /** Set on a custom line (sold as the shop's "Other item" under this name). */
  lineName: string | null;
  /** The line's own note, printed under its name. */
  description: string | null;
  qty: number;
  /** The pack it was entered in (null = the base unit) and its size; qty is in base units. */
  unitName: string | null;
  unitFactor: number;
  unitPrice: number;
  /** qty × unit price. */
  /** qty × price, less the item's own discount (itemDiscount). */
  lineTotal: number;
  itemDiscount: number;
  /** This line's share of the bill discount. */
  discount: number;
  /** Its tax rule on the day (null = no sales tax), and the tax charged on it. */
  taxRate: number | null;
  taxKind: TaxKind | null;
  tax: number;
  /** Further tax on it (a buyer with no STRN). */
  furtherTax: number;
  /** What the customer paid for the line (after discount, with tax); null on bills from before per-line tax. */
  amount: number | null;
  /** The item's HS code, printed on a tax invoice. */
  hsCode: string | null;
  /** The batches the item left from (a medicine), soonest expiry first; printed under its name. */
  batches: { batchNo: string; expiresOn: number | null }[];
}

export interface SaleDetail {
  id: string;
  invoiceNumber: string;
  /** The branch the bill was made at (its address prints on the bill). */
  branchId: string | null;
  date: number;
  partyId: string | null;
  partyName: string | null;
  partyPhone: string | null;
  partyAddress: string | null;
  partyTaxId: string | null;
  partyStrn: string | null;
  partyProvince: Province | null;
  /** The customer is set to pay advance income tax (236H) now (for a bill made again from this one). */
  partyAdvanceTax: boolean | null;
  subtotal: number;
  discount: number;
  tax: number;
  /** Further tax (a buyer with no STRN) and advance income tax (236H), both in `total`. */
  furtherTax: number;
  advanceTax: number;
  /** Extra charges on top of the goods (paisa) and what they were for. */
  charges: number;
  chargesLabel: string | null;
  /** When an unpaid khata bill is due (start of that day). */
  dueDate: number | null;
  total: number;
  /** How the bill charged sales tax: true = in the prices, false = on top, null = no sales tax. */
  pricesIncludeTax: boolean | null;
  paymentStatus: string;
  /** "pos" (till receipt) or "invoice" (A4): a reprint uses the same layout. */
  channel: string;
  /** When it was saved (the bill's time; `date` may be a backdated day). */
  createdAt: number;
  voidedAt: number | null;
  /** Who made the sale, when known. */
  cashierName: string | null;
  /** Paisa per account (cash, bank, wallet) taken against this bill, in the order first used; negative = paid out. */
  payments: { accountId: string; accountName: string; accountType: AccountType; amount: number }[];
  /** Paisa of a return's credit used on this bill (an exchange). */
  exchangeCredit: number;
  /** The return that credit came from, so an edit uses it again. */
  exchangeReturn: { id: string; number: string } | null;
  /** Paisa given back on returns against this bill (any method); a bill with a return can't be changed or deleted. */
  returned: number;
  /** The customer's khata balance before this bill (+ = they owed us); null without a customer. */
  partyBalanceBefore: number | null;
  /** Paisa still owed on this bill after khata payments settled it (ledger/bill-matching); null for a walk-in or voided bill. */
  owed: number | null;
  /** A bill a person deleted: who, why, and the bill it was made again as (plans/research/bills.md "Deleted bills"). */
  deleted: { byName: string | null; reason: DeleteReason | null; note: string | null; remadeAs: string | null } | null;
  /** "Bring back": the number of the deleted bill this one was made again from. */
  remadeFrom: string | null;
  /** The bill at FBR (null = not a bill for FBR): its state, FBR's number once sent, or why it didn't go. */
  fbr: { status: FbrStatus; invoiceNo: string | null; error: string | null; sentAt: number | null } | null;
  lines: SaleDetailLine[];
}

export interface GetSaleDetailInput {
  businessId: string;
  saleId: string;
}

const voider = alias(users, "voider");
const linked = alias(sales, "linked");

/** Bills linked to this one: the edit that replaced it, the bill it was made again as, the deleted bill it was made from. */
async function linkedBills(
  db: DbClient,
  businessId: string,
  sale: { id: string; voidedAt: number | null; remadeFromSaleId: string | null },
) {
  const rows = await db
    .select({
      id: linked.id,
      number: linked.invoiceNumber,
      replaces: linked.replacesSaleId,
      remadeFrom: linked.remadeFromSaleId,
      voidedAt: linked.voidedAt,
    })
    .from(linked)
    .where(
      and(
        eq(linked.businessId, businessId),
        or(
          sale.voidedAt ? or(eq(linked.replacesSaleId, sale.id), eq(linked.remadeFromSaleId, sale.id)) : undefined,
          sale.remadeFromSaleId ? eq(linked.id, sale.remadeFromSaleId) : undefined,
        ),
      ),
    );
  return {
    replaced: rows.some((r) => r.replaces === sale.id),
    remadeAs: rows.find((r) => r.remadeFrom === sale.id && !r.voidedAt)?.number ?? null,
    remadeFrom: rows.find((r) => r.id === sale.remadeFromSaleId)?.number ?? null,
  };
}

/** Read-only — a posted sale isn't editable from here yet (see record-party-payment.ts's note on why). */
export async function getSaleDetail(db: DbClient, input: GetSaleDetailInput): Promise<SaleDetail | null> {
  const [sale] = await db
    .select({
      id: sales.id,
      invoiceNumber: sales.invoiceNumber,
      branchId: sales.branchId,
      date: sales.date,
      subtotal: sales.subtotal,
      discount: sales.discount,
      tax: sales.tax,
      furtherTax: sales.furtherTax,
      advanceTax: sales.advanceTax,
      charges: sales.charges,
      chargesLabel: sales.chargesLabel,
      dueDate: sales.dueDate,
      total: sales.total,
      pricesIncludeTax: sales.pricesIncludeTax,
      paymentStatus: sales.paymentStatus,
      channel: sales.channel,
      createdAt: sales.createdAt,
      voidedAt: sales.voidedAt,
      voidedByName: voider.name,
      voidReason: sales.voidReason,
      voidNote: sales.voidNote,
      remadeFromSaleId: sales.remadeFromSaleId,
      fbrStatus: sales.fbrStatus,
      fbrInvoiceNo: sales.fbrInvoiceNo,
      fbrError: sales.fbrError,
      fbrSentAt: sales.fbrSentAt,
      cashierName: users.name,
      partyId: sales.partyId,
      partyName: parties.name,
      partyPhone: parties.phone,
      partyAddress: parties.address,
      partyTaxId: parties.taxId,
      partyStrn: parties.strn,
      partyProvince: parties.province,
      partyAdvanceTax: parties.advanceTax,
    })
    .from(sales)
    .leftJoin(parties, eq(parties.id, sales.partyId))
    .leftJoin(users, eq(users.id, sales.createdBy))
    .leftJoin(voider, eq(voider.id, sales.voidedBy))
    .where(and(eq(sales.id, input.saleId), eq(sales.businessId, input.businessId)));

  if (!sale) return null;

  const soldLines = await db
    .select({
      itemId: saleItems.itemId,
      itemName: sql<string>`COALESCE(${saleItems.lineName}, ${items.name})`,
      lineName: saleItems.lineName,
      description: saleItems.description,
      qty: saleItems.qty,
      unitName: saleItems.unitName,
      unitFactor: saleItems.unitFactor,
      unitPrice: saleItems.unitPrice,
      lineTotal: saleItems.lineTotal,
      itemDiscount: saleItems.itemDiscount,
      discount: saleItems.discount,
      taxRate: saleItems.taxRate,
      taxKind: saleItems.taxKind,
      tax: saleItems.tax,
      furtherTax: saleItems.furtherTax,
      amount: saleItems.amount,
      hsCode: items.hsnCode,
    })
    .from(saleItems)
    .innerJoin(items, eq(items.id, saleItems.itemId))
    .where(eq(saleItems.saleId, input.saleId))
    .orderBy(asc(saleItems.position));
  const sold = await db
    .selectDistinct({ itemId: stockLedger.itemId, batchNo: itemBatches.batchNo, expiresOn: itemBatches.expiresOn })
    .from(stockLedger)
    .innerJoin(itemBatches, eq(itemBatches.id, stockLedger.batchId))
    .where(
      and(eq(stockLedger.businessId, input.businessId), eq(stockLedger.refType, "sale"), eq(stockLedger.refId, input.saleId)),
    );
  sold.sort((a, b) => (a.expiresOn ?? Infinity) - (b.expiresOn ?? Infinity));
  const lines = soldLines.map((line) => ({
    ...line,
    batches: sold.filter((b) => b.itemId === line.itemId).map(({ batchNo, expiresOn }) => ({ batchNo, expiresOn })),
  }));

  const payments = await db
    .select({
      accountId: accountLedger.accountId,
      accountName: accounts.name,
      accountType: accounts.type,
      amount: sql<number>`SUM(${accountLedger.amountDelta})`,
      firstAt: min(accountLedger.createdAt),
    })
    .from(accountLedger)
    .innerJoin(accounts, eq(accounts.id, accountLedger.accountId))
    .where(
      and(eq(accountLedger.businessId, input.businessId), eq(accountLedger.refType, "sale"), eq(accountLedger.refId, sale.id)),
    )
    .groupBy(accountLedger.accountId, accounts.name, accounts.type)
    .orderBy(asc(min(accountLedger.createdAt)), asc(accounts.name));

  const [exchange] = await db
    .select({ id: saleReturns.id, number: saleReturns.returnNumber, total: saleReturns.total })
    .from(saleReturns)
    .where(
      and(eq(saleReturns.businessId, input.businessId), eq(saleReturns.exchangeSaleId, sale.id), isNull(saleReturns.voidedAt)),
    );

  const [returns] = await db
    .select({ total: sql<number>`COALESCE(SUM(${saleReturns.total}), 0)` })
    .from(saleReturns)
    .where(and(eq(saleReturns.businessId, input.businessId), eq(saleReturns.saleId, sale.id), isNull(saleReturns.voidedAt)));

  // Everything on the khata before this bill was saved; never this bill's own entries, even backdated payments.
  let partyBalanceBefore: number | null = null;
  if (sale.partyId) {
    const [before] = await db
      .select({ total: sql<number>`COALESCE(SUM(${ledgerEvents.amountDelta}), 0)` })
      .from(ledgerEvents)
      .where(
        and(
          eq(ledgerEvents.businessId, input.businessId),
          eq(ledgerEvents.partyId, sale.partyId),
          // At or before the moment it was saved: an entry in the same millisecond came first (this bill's own are excluded below).
          lte(ledgerEvents.createdAt, sale.createdAt),
          // SQL's NULL <> x is never true: entries without a source (opening balance) must still count.
          or(isNull(ledgerEvents.refId), ne(ledgerEvents.refId, sale.id)),
        ),
      );
    partyBalanceBefore = Number(before?.total ?? 0);
  }

  const owed = await partyBillOwed(db, input.businessId, {
    kind: "sale",
    id: sale.id,
    partyId: sale.partyId,
    voidedAt: sale.voidedAt,
  });
  const { voidedByName, voidReason, voidNote, remadeFromSaleId, fbrStatus, fbrInvoiceNo, fbrError, fbrSentAt, ...bill } = sale;
  const links =
    sale.voidedAt || remadeFromSaleId
      ? await linkedBills(db, input.businessId, { id: sale.id, voidedAt: sale.voidedAt, remadeFromSaleId })
      : null;
  return {
    ...bill,
    deleted:
      sale.voidedAt && !links?.replaced
        ? { byName: voidedByName, reason: voidReason, note: voidNote, remadeAs: links?.remadeAs ?? null }
        : null,
    remadeFrom: links?.remadeFrom ?? null,
    fbr: fbrStatus ? { status: fbrStatus, invoiceNo: fbrInvoiceNo, error: fbrError, sentAt: fbrSentAt } : null,
    paymentStatus: owed === null ? sale.paymentStatus : billPaymentStatus(owed.owed, sale.total - owed.returned),
    owed: owed?.owed ?? null,
    payments: payments
      .map((p) => ({ accountId: p.accountId, accountName: p.accountName, accountType: p.accountType, amount: Number(p.amount) }))
      .filter((p) => p.amount !== 0),
    exchangeCredit: exchange?.total ?? 0,
    exchangeReturn: exchange ? { id: exchange.id, number: exchange.number } : null,
    returned: Number(returns?.total ?? 0),
    partyBalanceBefore,
    lines,
  };
}
