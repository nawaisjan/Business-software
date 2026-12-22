import { and, eq } from "drizzle-orm";
import { parties, type DbClient, type Party } from "@business-suite/db";
import { updateRow, withTransaction } from "../lib/db";
import { now } from "@business-suite/types";

/** A reminder went out (WhatsApp opened or message copied): it leaves "Reminders to send" for a week. */
export async function markPartyReminded(db: DbClient, businessId: string, partyId: string, at = now()): Promise<Party> {
  return withTransaction(db, async (tx) => {
    const [party] = await tx
      .select({ id: parties.id })
      .from(parties)
      .where(and(eq(parties.id, partyId), eq(parties.businessId, businessId)));
    if (!party) throw new Error("Party not found.");
    return updateRow(tx, parties, party.id, { lastRemindedAt: at });
  });
}
