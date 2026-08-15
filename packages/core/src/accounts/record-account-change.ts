import { accountLedger, type DbClient, type NewAccountLedgerEntry } from "@business-suite/db";

export type RecordAccountChangeInput = Omit<NewAccountLedgerEntry, "id" | "createdAt">;

export async function recordAccountChange(db: DbClient, input: RecordAccountChangeInput) {
  const [entry] = await db.insert(accountLedger).values(input).returning();
  return entry;
}
