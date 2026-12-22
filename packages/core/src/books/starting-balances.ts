import { and, asc, eq, isNull, sql } from "drizzle-orm";
import {
  accountLedger,
  accounts,
  businesses,
  ledgerEvents,
  loans,
  parties,
  stockLedger,
  type DbClient,
} from "@business-suite/db";
import { formatMoney, now, toPaisa, type AccountType, type PartyType } from "@business-suite/types";
import { insertRow, updateRow, withTransaction } from "../lib/db";
import { recordAccountChange } from "../accounts/record-account-change";
import { loanOwed } from "../accounts/money-entries";
import { postJournal, postOpeningBalance } from "./post-journal";
import { saveStartingBalancesSchema, type SaveStartingBalancesInput } from "../validation/starting-balances.schema";

export interface StartingBalances {
  /** The "as of" day; the day the shop was set up until the owner picks one. */
  asOf: number;
  /** False until the owner has saved the page once. */
  isSet: boolean;
  accounts: { id: string; name: string; type: AccountType; amount: number }[];
  parties: { id: string; name: string; type: PartyType; amount: number }[];
  loans: { id: string; lender: string; amount: number }[];
  /** Opening stock at cost (entered per item), read-only here. */
  stockValue: number;
}

/** What each starting balance is now (paisa): the sum of its opening rows, so every till agrees. */
export async function getStartingBalances(db: DbClient, businessId: string): Promise<StartingBalances> {
  const [business] = await db.select().from(businesses).where(eq(businesses.id, businessId));
  if (!business) throw new Error("Business not found.");
  const accountRows = await db
    .select({
      id: accounts.id,
      name: accounts.name,
      type: accounts.type,
      amount: sql<number>`COALESCE(SUM(CASE WHEN ${accountLedger.refType} = 'account' AND ${accountLedger.refId} = ${accounts.id} THEN ${accountLedger.amountDelta} END), 0)`,
    })
    .from(accounts)
    .leftJoin(accountLedger, eq(accountLedger.accountId, accounts.id))
    // A closed account is out of use (its balance is zero), so it has no starting balance to set.
    .where(and(eq(accounts.businessId, businessId), isNull(accounts.archivedAt)))
    .groupBy(accounts.id, accounts.name, accounts.type)
    .orderBy(asc(accounts.createdAt), asc(accounts.id));
  const partyRows = await db
    .select({
      id: parties.id,
      name: parties.name,
      type: parties.type,
      amount: sql<number>`COALESCE(SUM(${ledgerEvents.amountDelta}), 0)`,
    })
    .from(parties)
    .leftJoin(ledgerEvents, and(eq(ledgerEvents.partyId, parties.id), eq(ledgerEvents.refType, "opening_balance")))
    .where(eq(parties.businessId, businessId))
    .groupBy(parties.id, parties.name, parties.type)
    .orderBy(asc(parties.name), asc(parties.id));
  const loanRows = await db
    .select({ id: loans.id, lender: loans.lender, amount: loans.startingOwed })
    .from(loans)
    .where(and(eq(loans.businessId, businessId), isNull(loans.archivedAt)))
    .orderBy(asc(loans.createdAt), asc(loans.id));
  const [stock] = await db
    .select({ value: sql<number>`COALESCE(SUM(${stockLedger.valueDelta}), 0)` })
    .from(stockLedger)
    .where(and(eq(stockLedger.businessId, businessId), eq(stockLedger.refType, "item")));
  return {
    asOf: business.startingBalancesDate ?? business.createdAt,
    isSet: business.startingBalancesDate != null,
    accounts: accountRows.map((a) => ({ ...a, amount: Number(a.amount) })),
    parties: partyRows.map((p) => ({ ...p, amount: Number(p.amount) })),
    loans: loanRows,
    stockValue: Number(stock?.value ?? 0),
  };
}

/**
 * Saves the Starting balances page: each changed balance gets a row for the difference, dated the
 * "as of" day, and its entry in the books against the owner's starting money. Nothing is overwritten,
 * so a change made on another till adds up instead of being lost. Returns how many balances changed.
 */
export async function saveStartingBalances(
  db: DbClient,
  ctx: { businessId: string; createdBy?: string },
  rawInput: SaveStartingBalancesInput,
): Promise<{ changed: number }> {
  const input = saveStartingBalancesSchema.parse(rawInput);
  if (input.asOf > now()) throw new Error("The starting date can't be in the future.");
  const { businessId } = ctx;
  const date = input.asOf;
  return withTransaction(db, async (tx) => {
    const now = await getStartingBalances(tx, businessId);
    const find = <T extends { id: string }>(list: T[], id: string, what: string) => {
      const found = list.find((x) => x.id === id);
      if (!found) throw new Error(`That ${what} doesn't exist.`);
      return found;
    };
    let changed = 0;

    for (const a of input.accounts) {
      const account = find(now.accounts, a.accountId, "account");
      const diff = toPaisa(a.amount) - account.amount;
      if (!diff) continue;
      await recordAccountChange(tx, {
        businessId,
        accountId: account.id,
        amountDelta: diff,
        reason: "opening_balance",
        refType: "account",
        refId: account.id,
        createdAt: date,
      });
      await updateRow(tx, accounts, account.id, { openingBalance: toPaisa(a.amount) });
      await postOpeningBalance(tx, { businessId, refType: "account", refId: account.id, date });
      changed++;
    }

    for (const p of input.parties) {
      const party = find(now.parties, p.partyId, "customer or supplier");
      const diff = toPaisa(p.amount) - party.amount;
      if (!diff) continue;
      await insertRow(tx, ledgerEvents, {
        businessId,
        partyId: party.id,
        amountDelta: diff,
        refType: "opening_balance",
        refId: party.id,
        createdAt: date,
      });
      await updateRow(tx, parties, party.id, { openingBalance: toPaisa(p.amount) });
      await postOpeningBalance(tx, { businessId, refType: "opening_balance", refId: party.id, date });
      changed++;
    }

    for (const l of input.loans) {
      let loanId = l.loanId;
      let before = 0;
      if (loanId) {
        before = find(now.loans, loanId, "loan").amount;
      } else {
        const lender = l.lender!;
        if (now.loans.some((x) => x.lender.toLowerCase() === lender.toLowerCase()))
          throw new Error(`${lender} is already in the loans list.`);
        if (!toPaisa(l.amount)) continue;
        loanId = (await insertRow(tx, loans, { businessId, lender, startingOwed: 0 })).id;
      }
      const diff = toPaisa(l.amount) - before;
      if (!diff) continue;
      // Lowering it can't leave less owed than nothing (repayments already made count).
      const owedAfter = (await loanOwed(tx, businessId, loanId)) + diff;
      if (owedAfter < 0) {
        const lender = l.lender ?? find(now.loans, loanId, "loan").lender;
        throw new Error(
          `More than that was already repaid to ${lender}. The starting amount must be at least ${formatMoney(toPaisa(l.amount) - owedAfter)}.`,
        );
      }
      await updateRow(tx, loans, loanId, { startingOwed: toPaisa(l.amount) });
      await postLoanStart(tx, businessId, loanId, diff, date);
      changed++;
    }

    await updateRow(tx, businesses, businessId, { startingBalancesDate: date });
    return { changed };
  });
}

/** A loan already running at the start: owed to the lender, against the owner's starting money (no cash moved). */
export function postLoanStart(db: DbClient, businessId: string, loanId: string, amount: number, date: number, history = false) {
  return postJournal(db, {
    businessId,
    date,
    refType: "loan_start",
    refId: loanId,
    lines: [{ account: { loanId }, amount: -amount }],
    balanceTo: "opening_balance_equity",
    history,
  });
}
