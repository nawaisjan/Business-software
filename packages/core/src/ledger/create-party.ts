import { ledgerEvents, parties, type DbClient, type Party } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { blankToNull } from "../lib/image";
import { createPartySchema, type CreatePartyInput } from "../validation/party.schema";
import { withTransaction, insertRow, type Db } from "../lib/db";
import { postOpeningBalance } from "../books/post-journal";
import { canonicalArea } from "./party-areas";

export interface CreatePartyContext {
  businessId: string;
}

/**
 * Inserts a validated party (inside the caller's transaction). The opening balance is never
 * stored as a "current balance" — it becomes the first ledger_events row, so the balance has
 * exactly one code path (SUM the events). Shared by the Add Party form and imports.
 */
export async function insertParty(tx: Db, businessId: string, input: CreatePartyInput): Promise<Party> {
  const party = await insertRow(tx, parties, {
    businessId,
    name: input.name,
    phone: blankToNull(input.phone),
    type: input.type,
    address: blankToNull(input.address),
    taxId: blankToNull(input.taxId),
    strn: blankToNull(input.strn),
    province: input.province ?? null,
    advanceTax: input.advanceTax ?? false,
    openingBalance: toPaisa(input.openingBalance),
    creditLimit: input.creditLimit != null ? toPaisa(input.creditLimit) : null,
    creditDays: input.creditDays ?? null,
    area: await canonicalArea(tx, businessId, input.area),
    remindersOff: input.remindersOff ?? false,
  });
  if (input.openingBalance !== 0) {
    await tx.insert(ledgerEvents).values({
      businessId,
      partyId: party.id,
      amountDelta: toPaisa(input.openingBalance),
      refType: "opening_balance",
      refId: party.id,
    });
    await postOpeningBalance(tx, { businessId, refType: "opening_balance", refId: party.id });
  }
  return party;
}

/** The party and its opening balance are written together, or not at all. */
export async function createParty(db: DbClient, ctx: CreatePartyContext, rawInput: CreatePartyInput): Promise<Party> {
  const input = createPartySchema.parse(rawInput);
  return withTransaction(db, async (tx) => insertParty(tx, ctx.businessId, input));
}
