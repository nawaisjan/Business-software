import { and, eq } from "drizzle-orm";
import { parties, type DbClient, type Party } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import { blankToNull } from "../lib/image";
import { updatePartySchema, type UpdatePartyInput } from "../validation/party.schema";
import { updateRow, withTransaction } from "../lib/db";
import { canonicalArea } from "./party-areas";

/** Saves a party's details; returns the row before and after (for the activity log). */
export async function updateParty(
  db: DbClient,
  businessId: string,
  rawInput: UpdatePartyInput,
): Promise<{ before: Party; after: Party }> {
  const input = updatePartySchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const before = (
      await tx
        .select()
        .from(parties)
        .where(and(eq(parties.id, input.partyId), eq(parties.businessId, businessId)))
    )[0];
    if (!before) throw new Error("Party not found.");
    const after = await updateRow(tx, parties, before.id, {
      name: input.name,
      type: input.type ?? before.type,
      phone: blankToNull(input.phone),
      address: blankToNull(input.address),
      taxId: blankToNull(input.taxId),
      strn: blankToNull(input.strn),
      province: input.province ?? null,
      advanceTax: input.advanceTax ?? before.advanceTax,
      creditLimit: input.creditLimit != null ? toPaisa(input.creditLimit) : null,
      creditDays: input.creditDays ?? null,
      area: await canonicalArea(tx, businessId, input.area),
      remindersOff: input.remindersOff ?? before.remindersOff,
    });
    return { before, after };
  });
}
