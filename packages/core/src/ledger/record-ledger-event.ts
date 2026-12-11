import { ledgerEvents, type DbClient, type NewLedgerEvent } from "@business-suite/db";
import { insertRow } from "../lib/db";

export type RecordLedgerEventInput = Omit<NewLedgerEvent, "id" | "createdAt">;

/** Appends one party-balance movement. See record-stock-change.ts — same append-only rule. */
export async function recordLedgerEvent(db: DbClient, input: RecordLedgerEventInput) {
  const entry = await insertRow(db, ledgerEvents, input);
  return entry;
}
