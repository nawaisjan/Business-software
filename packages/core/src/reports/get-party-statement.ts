import { and, eq, gte, lt, not, sql, asc, inArray, or } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { ledgerEvents, accountLedger, cheques, type DbClient } from "@business-suite/db";

export interface PartyStatementRow {
  id: string;
  date: number;
  refType: string | null;
  refId: string | null;
  amountDelta: number;
  runningBalance: number;
  /** Cash/bank account of a standalone You Gave / You Got payment; null for other entries. */
  accountId: string | null;
  /** Note typed on a standalone payment; null when none. */
  note: string | null;
  /** Cheque number for a cleared cheque, its bounce charge, or the reversal when it bounced; null otherwise. */
  chequeNumber: string | null;
  /** For a reversal: what kind of entry it undoes ("payment", "cheque"…); null otherwise. */
  reversedRefType: string | null;
}

export interface PartyStatementResult {
  openingBalance: number;
  rows: PartyStatementRow[];
  closingBalance: number;
}

export interface GetPartyStatementInput {
  businessId: string;
  partyId: string;
  dateStart: number;
  dateEnd: number;
}

/**
 * Entries whose undo hides both rows (plans/research/bills.md "Deleted bills"): a deleted or edited
 * bill or You gave / You got, its settlement discount, or a bank charge added twice. The pair adds
 * up to nothing, so the balance is the same; the khata reads as if the wrong entry was never made.
 * A bounced cheque (also a reversal) stays: it really happened.
 */
const UNDONE_TYPES = sql.raw(
  "'sale', 'purchase', 'payment', 'settlement_discount', 'sale_return', 'purchase_return', 'cheque_charge'",
);
/** True for a row that was undone, or the row that undid it (index ledger_events_ref_idx). */
const isUndonePair = sql`(
  (${ledgerEvents.refType} IN (${UNDONE_TYPES}) AND EXISTS (
    SELECT 1 FROM ledger_events undoing WHERE undoing.ref_type = 'reversal' AND undoing.ref_id = ${ledgerEvents.id}))
  OR (${ledgerEvents.refType} = 'reversal' AND EXISTS (
    SELECT 1 FROM ledger_events undone WHERE undone.id = ${ledgerEvents.refId} AND undone.ref_type IN (${UNDONE_TYPES})))
)`;

/** Positive balance = the party owes the business, same convention as everywhere else (see ledger-events.ts). */
export async function getPartyStatement(db: DbClient, input: GetPartyStatementInput): Promise<PartyStatementResult> {
  const { businessId, partyId, dateStart, dateEnd } = input;

  const [openingRow] = await db
    .select({ total: sql<number>`COALESCE(SUM(${ledgerEvents.amountDelta}), 0)` })
    .from(ledgerEvents)
    .where(
      and(
        eq(ledgerEvents.businessId, businessId),
        eq(ledgerEvents.partyId, partyId),
        lt(ledgerEvents.createdAt, dateStart),
        not(isUndonePair),
      ),
    );
  const openingBalance = openingRow?.total ?? 0;

  const reversed = alias(ledgerEvents, "reversed");
  const entries = await db
    .select({
      id: ledgerEvents.id,
      date: ledgerEvents.createdAt,
      refType: ledgerEvents.refType,
      refId: ledgerEvents.refId,
      amountDelta: ledgerEvents.amountDelta,
      note: ledgerEvents.note,
      accountId: accountLedger.accountId,
      chequeNumber: cheques.number,
      reversedRefType: reversed.refType,
    })
    .from(ledgerEvents)
    // Each standalone payment has exactly one account row (refType "payment", refId = the
    // ledger entry id), so this join never duplicates statement rows.
    .leftJoin(accountLedger, and(eq(accountLedger.refType, "payment"), eq(accountLedger.refId, ledgerEvents.id)))
    .leftJoin(reversed, and(eq(ledgerEvents.refType, "reversal"), eq(reversed.id, ledgerEvents.refId)))
    .leftJoin(
      cheques,
      or(
        and(inArray(ledgerEvents.refType, ["cheque", "cheque_charge"]), eq(cheques.id, ledgerEvents.refId)),
        and(eq(reversed.refType, "cheque"), eq(cheques.id, reversed.refId)),
      ),
    )
    .where(
      and(
        eq(ledgerEvents.businessId, businessId),
        eq(ledgerEvents.partyId, partyId),
        gte(ledgerEvents.createdAt, dateStart),
        lt(ledgerEvents.createdAt, dateEnd),
        not(isUndonePair),
      ),
    )
    // A settlement discount shares its payment's moment: show it after the payment, and keep
    // any other same-moment entries in a fixed order on both databases.
    .orderBy(
      asc(ledgerEvents.createdAt),
      asc(sql`CASE WHEN ${ledgerEvents.refType} = 'settlement_discount' THEN 1 ELSE 0 END`),
      asc(ledgerEvents.id),
    );

  let runningBalance = openingBalance;
  const rows: PartyStatementRow[] = entries.map((entry) => {
    runningBalance += entry.amountDelta;
    return { ...entry, runningBalance };
  });

  return { openingBalance, rows, closingBalance: runningBalance };
}
