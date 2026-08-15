import { toPaisa } from "@business-suite/types";
import type { DbClient } from "@business-suite/db";
import {
  recordAccountTransactionSchema,
  type RecordAccountTransactionInput,
} from "../validation/account.schema";
import { recordAccountChange } from "./record-account-change";

export interface RecordAccountTransactionContext {
  businessId: string;
}

/** Cash-in adds to the balance, cash-out subtracts — the sign flip happens here, once. */
export async function recordAccountTransaction(
  db: DbClient,
  ctx: RecordAccountTransactionContext,
  rawInput: RecordAccountTransactionInput,
) {
  const input = recordAccountTransactionSchema.parse(rawInput);
  const signedAmount = input.direction === "in" ? toPaisa(input.amount) : -toPaisa(input.amount);

  return recordAccountChange(db, {
    businessId: ctx.businessId,
    accountId: input.accountId,
    amountDelta: signedAmount,
    reason: input.reason || (input.direction === "in" ? "Cash in" : "Cash out"),
    refType: "manual",
    createdAt: input.date,
  });
}
