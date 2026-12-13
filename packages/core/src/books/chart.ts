import { and, eq } from "drizzle-orm";
import { accounts, ledgerAccounts, loans, type DbClient } from "@business-suite/db";
import type { LedgerAccountRole, LedgerAccountType } from "@business-suite/types";
import { insertRow } from "../lib/db";
import { fixedId } from "../lib/fixed-id";

type SingleRole = Exclude<LedgerAccountRole, "cash_bank" | "expense" | "loan">;

/** The shop's system accounts: plain names (owners may rename them), found by role. */
export const SYSTEM_ACCOUNTS: Record<SingleRole, { name: string; type: LedgerAccountType }> = {
  receivable: { name: "Customers owe you", type: "asset" },
  inventory: { name: "Stock", type: "asset" },
  input_tax: { name: "Sales tax paid on purchases", type: "asset" },
  payable: { name: "You owe suppliers", type: "liability" },
  tax_payable: { name: "Sales tax collected", type: "liability" },
  advance_tax_payable: { name: "Advance income tax collected", type: "liability" },
  customer_credit: { name: "Customers' exchange credit", type: "liability" },
  sales: { name: "Sales", type: "income" },
  other_income: { name: "Other income", type: "income" },
  discount_received: { name: "Discounts from suppliers", type: "income" },
  stock_gain: { name: "Stock found", type: "income" },
  cogs: { name: "Cost of goods sold", type: "expense" },
  discount_allowed: { name: "Discounts to customers", type: "expense" },
  stock_loss: { name: "Stock lost or damaged", type: "expense" },
  cash_over_short: { name: "Cash over or short", type: "expense" },
  bank_charges: { name: "Bank charges", type: "expense" },
  round_off: { name: "Round off", type: "expense" },
  owner_capital: { name: "Owner's money in", type: "equity" },
  drawings: { name: "Owner's money out", type: "equity" },
  opening_balance_equity: { name: "Owner's starting money", type: "equity" },
  retained_earnings: { name: "Profit kept in the business", type: "equity" },
};

/** A system account by role, a cash/bank account's own account, or an expense category's. */
export type LedgerAccountTarget =
  | SingleRole
  | { cashBankAccountId: string }
  | { expenseCategory: string }
  | { incomeCategory: string }
  | { loanId: string }
  | { ledgerAccountId: string };

/**
 * The ledger account a posting goes to, created the first time it's needed. Ids are fixed per
 * shop and target, so tills that create it offline end up with one account after sync.
 */
export async function ledgerAccountFor(db: DbClient, businessId: string, target: LedgerAccountTarget): Promise<string> {
  if (typeof target === "object" && "ledgerAccountId" in target) return target.ledgerAccountId;
  let key: string;
  let row: { name: string; type: LedgerAccountType; role: LedgerAccountRole; accountId?: string };
  if (typeof target === "string") {
    key = target;
    row = { ...SYSTEM_ACCOUNTS[target], role: target };
  } else if ("cashBankAccountId" in target) {
    key = `cash_bank:${target.cashBankAccountId}`;
    const [account] = await db
      .select({ name: accounts.name })
      .from(accounts)
      .where(and(eq(accounts.id, target.cashBankAccountId), eq(accounts.businessId, businessId)));
    if (!account) throw new Error("Cash or bank account not found.");
    row = { name: account.name, type: "asset", role: "cash_bank", accountId: target.cashBankAccountId };
  } else if ("loanId" in target) {
    key = `loan:${target.loanId}`;
    const [loan] = await db
      .select({ lender: loans.lender })
      .from(loans)
      .where(and(eq(loans.id, target.loanId), eq(loans.businessId, businessId)));
    if (!loan) throw new Error("Loan not found.");
    row = { name: `Loan from ${loan.lender}`, type: "liability", role: "loan" };
  } else if ("incomeCategory" in target) {
    const name = target.incomeCategory.trim();
    // "Other" is the shop's own Other income account.
    if (name.toLowerCase() === "other") return ledgerAccountFor(db, businessId, "other_income");
    key = `income:${name.toLowerCase()}`;
    row = { name, type: "income", role: "other_income" };
  } else {
    const name = target.expenseCategory.trim();
    key = `expense:${name.toLowerCase()}`;
    row = { name, type: "expense", role: "expense" };
  }
  const id = ledgerAccountIdFor(businessId, key);
  const [existing] = await db.select({ id: ledgerAccounts.id }).from(ledgerAccounts).where(eq(ledgerAccounts.id, id));
  if (!existing) await insertRow(db, ledgerAccounts, { id, businessId, ...row });
  return id;
}

/** The fixed id of a shop's ledger account by its key ("sales", "loan:<id>"…), without creating it. */
export function ledgerAccountIdFor(businessId: string, key: string): string {
  return fixedId("ledger-account", businessId, key);
}
