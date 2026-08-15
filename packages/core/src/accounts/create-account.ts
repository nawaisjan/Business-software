import { accounts, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { createAccountSchema, type CreateAccountInput } from "../validation/account.schema";
import { recordAccountChange } from "./record-account-change";

export interface CreateAccountContext {
  businessId: string;
  branchId?: string;
}

/** Same pattern as createParty/createItem — opening balance seeds the first ledger event. */
export async function createAccount(db: DbClient, ctx: CreateAccountContext, rawInput: CreateAccountInput) {
  const input = createAccountSchema.parse(rawInput);

  const [account] = await db
    .insert(accounts)
    .values({
      businessId: ctx.businessId,
      branchId: ctx.branchId,
      name: input.name,
      type: input.type,
      openingBalance: toPaisa(input.openingBalance),
    })
    .returning();

  if (!account) {
    throw new Error("Failed to create account");
  }

  if (input.openingBalance !== 0) {
    await recordAccountChange(db, {
      businessId: ctx.businessId,
      accountId: account.id,
      amountDelta: toPaisa(input.openingBalance),
      reason: "opening_balance",
      refType: "account",
      refId: account.id,
    });
  }

  return account;
}
