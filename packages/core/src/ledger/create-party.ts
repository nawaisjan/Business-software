import { parties, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { createPartySchema, type CreatePartyInput } from "../validation/party.schema";
import { recordLedgerEvent } from "./record-ledger-event";

export interface CreatePartyContext {
  businessId: string;
}

/**
 * Opening balance is never stored as the party's "current balance" — it becomes the
 * first ledger_events row instead, so the balance calculation has exactly one code
 * path (SUM the events) instead of two (read a column, or fall back to summing events).
 */
export async function createParty(
  db: DbClient,
  ctx: CreatePartyContext,
  rawInput: CreatePartyInput,
) {
  const input = createPartySchema.parse(rawInput);

  const [party] = await db
    .insert(parties)
    .values({
      businessId: ctx.businessId,
      name: input.name,
      phone: input.phone,
      type: input.type,
      address: input.address,
      openingBalance: toPaisa(input.openingBalance),
      creditLimit: input.creditLimit != null ? toPaisa(input.creditLimit) : null,
    })
    .returning();

  if (!party) {
    throw new Error("Failed to create party");
  }

  if (input.openingBalance !== 0) {
    await recordLedgerEvent(db, {
      businessId: ctx.businessId,
      partyId: party.id,
      amountDelta: toPaisa(input.openingBalance),
      refType: "opening_balance",
      refId: party.id,
    });
  }

  return party;
}
