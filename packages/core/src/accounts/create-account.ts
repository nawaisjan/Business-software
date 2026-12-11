import { accounts, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { createAccountSchema, type CreateAccountInput } from "../validation/account.schema";
import { recordAccountChange } from "./record-account-change";
import { insertRow, withTransaction } from "../lib/db";
import { postOpeningBalance } from "../books/post-journal";
import { checkAccountName } from "./update-account";

export interface CreateAccountContext {
  businessId: string;
  branchId?: string;
}

/** Same pattern as createParty/createItem — opening balance seeds the first ledger event. */
export async function createAccount(db: DbClient, ctx: CreateAccountContext, rawInput: CreateAccountInput) {
  const input = createAccountSchema.parse(rawInput);

  // The account, its opening balance and its entry in the books are saved together.
  return withTransaction(db, async (tx) => {
    await checkAccountName(tx, ctx.businessId, input.name);
    const account = await insertRow(tx, accounts, {
      businessId: ctx.businessId,
      // Cash belongs to the branch it is kept at; bank accounts and wallets are shared (plans/research/branches.md).
      branchId: input.type === "cash" ? ctx.branchId : null,
      name: input.name,
      type: input.type,
      accountNumber: input.accountNumber,
      openingBalance: toPaisa(input.openingBalance),
    });

    if (!account) {
      throw new Error("Failed to create account");
    }

    if (input.openingBalance !== 0) {
      await recordAccountChange(tx, {
        businessId: ctx.businessId,
        accountId: account.id,
        amountDelta: toPaisa(input.openingBalance),
        reason: "opening_balance",
        refType: "account",
        refId: account.id,
      });
      await postOpeningBalance(tx, { businessId: ctx.businessId, refType: "account", refId: account.id });
    }

    return account;
  });
}
