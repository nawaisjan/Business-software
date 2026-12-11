import { and, eq } from "drizzle-orm";
import { accounts, ledgerAccounts, type Account, type DbClient } from "@business-suite/db";
import { formatMoney } from "@business-suite/types";
import type { Db } from "../lib/db";
import { updateRow, withTransaction } from "../lib/db";
import { accountBalanceInTx } from "./get-account-balance";
import {
  closeAccountSchema,
  updateAccountSchema,
  type CloseAccountInput,
  type UpdateAccountInput,
} from "../validation/account.schema";

const sameName = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/** Two accounts can't share a name (ignoring case), closed ones included: "HBL" twice would confuse every picker. */
export async function checkAccountName(tx: Db, businessId: string, name: string, exceptId?: string) {
  const rows = await tx
    .select({ id: accounts.id, name: accounts.name, archivedAt: accounts.archivedAt })
    .from(accounts)
    .where(eq(accounts.businessId, businessId));
  const clash = rows.find((r) => r.id !== exceptId && sameName(r.name, name));
  if (clash) {
    throw new Error(
      clash.archivedAt != null
        ? `A closed account is called “${clash.name}”. Reopen it instead.`
        : `An account called “${clash.name}” already exists.`,
    );
  }
}

async function findAccount(tx: Db, businessId: string, id: string): Promise<Account> {
  const [account] = await tx
    .select()
    .from(accounts)
    .where(and(eq(accounts.id, id), eq(accounts.businessId, businessId)));
  if (!account) throw new Error("This account no longer exists.");
  return account;
}

/**
 * Rename an account, change its number or switch Bank ⇄ Wallet. Every entry points at the account
 * by id, so its history follows the new name; the books' mirror account is renamed with it.
 */
export async function updateAccount(db: DbClient, businessId: string, rawInput: UpdateAccountInput): Promise<Account> {
  const input = updateAccountSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const account = await findAccount(tx, businessId, input.id);
    if ((account.type === "cash") !== (input.type === "cash")) throw new Error("Cash in hand stays a cash account.");
    await checkAccountName(tx, businessId, input.name, account.id);
    if (account.name !== input.name) {
      const mirrors = await tx
        .select({ id: ledgerAccounts.id })
        .from(ledgerAccounts)
        .where(and(eq(ledgerAccounts.businessId, businessId), eq(ledgerAccounts.accountId, account.id)));
      for (const m of mirrors) await updateRow(tx, ledgerAccounts, m.id, { name: input.name });
    }
    return updateRow(tx, accounts, account.id, { name: input.name, type: input.type, accountNumber: input.accountNumber });
  });
}

/**
 * Close an account the shop no longer uses (kept for history, hidden from pickers, no new money)
 * or reopen it. Cash in hand can't be closed, and the money has to be moved out first.
 */
export async function closeAccount(db: DbClient, businessId: string, rawInput: CloseAccountInput): Promise<Account> {
  const input = closeAccountSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const account = await findAccount(tx, businessId, input.id);
    if (input.closed === (account.archivedAt != null)) return account;
    if (input.closed) {
      if (account.type === "cash") throw new Error("Cash in hand can't be closed.");
      const balance = await accountBalanceInTx(tx, { businessId, accountId: account.id });
      if (balance !== 0) {
        throw new Error(`${account.name} still has ${formatMoney(balance)}. Move the money out first.`);
      }
    }
    return updateRow(tx, accounts, account.id, { archivedAt: input.closed ? Date.now() : null });
  });
}
