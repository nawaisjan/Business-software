import { and, eq, gte, lt, sql, asc } from "drizzle-orm";
import { ledgerEvents, type DbClient } from "@business-suite/db";

export interface PartyStatementRow {
  id: string;
  date: number;
  refType: string | null;
  refId: string | null;
  amountDelta: number;
  runningBalance: number;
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

/** Positive balance = the party owes the business, same convention as everywhere else (see ledger-events.ts). */
export async function getPartyStatement(db: DbClient, input: GetPartyStatementInput): Promise<PartyStatementResult> {
  const { businessId, partyId, dateStart, dateEnd } = input;

  const [openingRow] = await db
    .select({ total: sql<number>`COALESCE(SUM(${ledgerEvents.amountDelta}), 0)` })
    .from(ledgerEvents)
    .where(and(eq(ledgerEvents.businessId, businessId), eq(ledgerEvents.partyId, partyId), lt(ledgerEvents.createdAt, dateStart)));
  const openingBalance = openingRow?.total ?? 0;

  const entries = await db
    .select({
      id: ledgerEvents.id,
      date: ledgerEvents.createdAt,
      refType: ledgerEvents.refType,
      refId: ledgerEvents.refId,
      amountDelta: ledgerEvents.amountDelta,
    })
    .from(ledgerEvents)
    .where(
      and(
        eq(ledgerEvents.businessId, businessId),
        eq(ledgerEvents.partyId, partyId),
        gte(ledgerEvents.createdAt, dateStart),
        lt(ledgerEvents.createdAt, dateEnd),
      ),
    )
    .orderBy(asc(ledgerEvents.createdAt));

  let runningBalance = openingBalance;
  const rows: PartyStatementRow[] = entries.map((entry) => {
    runningBalance += entry.amountDelta;
    return { ...entry, runningBalance };
  });

  return { openingBalance, rows, closingBalance: runningBalance };
}
