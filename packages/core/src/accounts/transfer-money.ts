import { accountLedger, type AccountLedgerEntry, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { transferMoneySchema, type TransferMoneyInput } from "../validation/account.schema";
import { postJournal } from "../books/post-journal";
import { insertRow, withTransaction } from "../lib/db";
import { openAccounts } from "../lib/owned";

export interface TransferMoneyContext {
  businessId: string;
}

export interface MoneyTransfer {
  transferId: string;
  outEntry: AccountLedgerEntry;
  inEntry: AccountLedgerEntry;
}

/**
 * "Move money" (Tally's contra entry): one transaction, two account_ledger rows, money out of
 * one account and into another, both refType "transfer" with the same refId (the transfer's id).
 * Not income or expense. Like other movements it doesn't refuse going below zero (offline tills
 * may not see each other's latest rows); the screen warns instead.
 */
export async function transferMoney(
  db: DbClient,
  ctx: TransferMoneyContext,
  rawInput: TransferMoneyInput,
): Promise<MoneyTransfer> {
  const input = transferMoneySchema.parse(rawInput);
  const amount = toPaisa(input.amount);
  const transferId = crypto.randomUUID();

  return withTransaction(db, async (tx) => {
    const found = await openAccounts(tx, ctx.businessId, [input.fromAccountId, input.toAccountId]);
    const name = (id: string) => found.find((a) => a.id === id)!.name;
    const from = name(input.fromAccountId);
    const to = name(input.toAccountId);

    const note = input.note ? ` (${input.note})` : "";
    const row = (accountId: string, amountDelta: number, reason: string) =>
      insertRow(tx, accountLedger, {
        businessId: ctx.businessId,
        accountId,
        amountDelta,
        reason: reason + note,
        refType: "transfer",
        refId: transferId,
        createdAt: input.date,
      });
    const outEntry = await row(input.fromAccountId, -amount, `Moved to ${to}`);
    const inEntry = await row(input.toAccountId, amount, `Moved from ${from}`);
    await postJournal(tx, {
      businessId: ctx.businessId,
      date: input.date,
      refType: "transfer",
      refId: transferId,
      fromLedgers: [{ refType: "transfer", refIds: [transferId] }],
    });
    return { transferId, outEntry, inEntry };
  });
}
