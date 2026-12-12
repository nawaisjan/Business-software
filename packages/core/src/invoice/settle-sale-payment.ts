import { and, eq } from "drizzle-orm";
import { saleReturns, sales } from "@business-suite/db";
import { toPaisa, type PaymentMode } from "@business-suite/types";
import type { Db } from "../lib/db";
import { openAccounts } from "../lib/owned";

export interface SalePaymentInput {
  businessId: string;
  /** The till's branch: cash tenders go only into its own drawer. */
  branchId?: string;
  /** Paisa. */
  total: number;
  partyId: string | null;
  /** Tenders in rupees. */
  payments: { accountId: string; amount: number }[];
  exchangeReturnId?: string;
  /** Where a leftover exchange credit is paid out in cash. */
  cashAccountId?: string;
}

export interface SalePaymentPlan {
  /** Account ledger rows to write (paisa; negative = paid out). */
  accountRows: { accountId: string; amount: number }[];
  /** Exchange credit applied (paisa) and the return it comes from. */
  credit: number;
  exchangeReturnId: string | null;
  /** Paisa that counts as paid on this sale (tenders kept + credit − anything paid out). */
  paid: number;
  paymentMode: PaymentMode | null;
}

/**
 * How a sale is paid (plans/research/split-payments.md): several tenders, each into its own
 * account; change only ever from cash; a walk-in must be covered in full; exchange credit
 * applied in full, with any leftover paid out in cash. Validates everything before the
 * sale writes anything; the caller writes the rows inside the same transaction.
 */
export async function settleSalePayment(tx: Db, input: SalePaymentInput): Promise<SalePaymentPlan> {
  const tenders = input.payments.map((p) => ({ accountId: p.accountId, amount: toPaisa(p.amount) }));
  const accountIds = [...new Set(tenders.map((t) => t.accountId))];
  const types = new Map((await openAccounts(tx, input.businessId, accountIds, input.branchId)).map((a) => [a.id, a.type]));

  let credit = 0;
  if (input.exchangeReturnId) {
    const ret = (
      await tx
        .select({
          total: saleReturns.total,
          refundMethod: saleReturns.refundMethod,
          usedOn: sales.invoiceNumber,
          voidedAt: saleReturns.voidedAt,
        })
        .from(saleReturns)
        .leftJoin(sales, eq(sales.id, saleReturns.exchangeSaleId))
        .where(and(eq(saleReturns.id, input.exchangeReturnId), eq(saleReturns.businessId, input.businessId)))
    )[0];
    if (!ret || ret.refundMethod !== "exchange" || ret.voidedAt) throw new Error("That exchange credit can't be found.");
    if (ret.usedOn) throw new Error(`That exchange credit was already used on sale ${ret.usedOn}.`);
    credit = ret.total;
  }

  const due = input.total - credit;
  const tendered = tenders.reduce((s, t) => s + t.amount, 0);
  let accountRows: SalePaymentPlan["accountRows"];

  if (due <= 0) {
    if (tenders.length > 0) throw new Error("The exchange credit already covers this bill, so nothing more is to be paid.");
    const payout = -due;
    if (payout > 0 && !input.cashAccountId) throw new Error("A cash account is needed to pay out the difference.");
    accountRows = payout > 0 ? [{ accountId: input.cashAccountId!, amount: -payout }] : [];
  } else {
    const nonCash = tenders.filter((t) => types.get(t.accountId) !== "cash").reduce((s, t) => s + t.amount, 0);
    if (nonCash > due) throw new Error("The bank/card payment is more than the bill. Change can only be given in cash.");
    if (!input.partyId) {
      // A walk-in has no khata for unpaid money to land on, and change above the bill isn't kept.
      if (tendered < due) throw new Error("A walk-in sale must be paid in full. Select a customer to sell on credit.");
      let cashNeeded = due - nonCash;
      accountRows = tenders.flatMap((t) => {
        if (types.get(t.accountId) !== "cash") return [t];
        const kept = Math.min(t.amount, cashNeeded);
        cashNeeded -= kept;
        return kept > 0 ? [{ accountId: t.accountId, amount: kept }] : [];
      });
    } else {
      // A customer with a khata: what's paid is recorded as given; any extra is an advance.
      accountRows = tenders;
    }
  }

  const paid = accountRows.reduce((s, r) => s + r.amount, 0) + credit;
  const paymentMode: PaymentMode | null =
    tenders.length + (credit > 0 ? 1 : 0) > 1 ? "split" : tenders.length === 1 ? types.get(tenders[0]!.accountId)! : null;

  return { accountRows, credit, exchangeReturnId: input.exchangeReturnId ?? null, paid, paymentMode };
}
