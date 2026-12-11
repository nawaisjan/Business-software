import { accountLedger, type DbClient, type NewAccountLedgerEntry } from "@business-suite/db";
import { insertRow } from "../lib/db";

export type RecordAccountChangeInput = Omit<NewAccountLedgerEntry, "id" | "createdAt"> & {
  /** Defaults to now — pass this when the user backdates a cash/bank entry. */
  createdAt?: number;
};

export async function recordAccountChange(db: DbClient, input: RecordAccountChangeInput) {
  const entry = await insertRow(db, accountLedger, input);
  return entry;
}
