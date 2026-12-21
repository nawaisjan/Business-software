import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import {
  accountLedger,
  accounts,
  cheques,
  journalLines,
  ledgerEvents,
  parties,
  type Cheque,
  type DbClient,
} from "@business-suite/db";
import type { ChequeStatus, PaymentDirection } from "@business-suite/types";
import { toPaisa } from "@business-suite/types";
import {
  bounceChequeSchema,
  bounceChequesSchema,
  clearChequeSchema,
  clearChequesSchema,
  recordChequeSchema,
  type BounceChequeInput,
  type BounceChequesInput,
  type ClearChequeInput,
  type ClearChequesInput,
  type RecordChequeInput,
} from "../validation/party.schema";
import { insertRow, updateRow, withTransaction, type Db } from "../lib/db";
import { undoDate } from "../books/month-lock";
import { postJournal, reverseJournal } from "../books/post-journal";
import { reversalOf } from "../lib/fixed-id";
import { reverseEntry } from "./record-party-payment";
import { dayLabel } from "../lib/day-label";
import { openAccount } from "../lib/owned";
import { recordDeletion, refuseIfClosed, type DeleteContext } from "../deletions/deletions";
import { deleteReasonSchema, type DeleteReasonInput } from "../validation/delete.schema";

/**
 * Cheques (plans/research/khata.md). A pending cheque is a promise, not money: the khata and
 * the bank move only when it clears, through the same khata + account pair as a payment
 * (refType "cheque", refId = the cheque). A bounce after clearing reverses that pair.
 */

export interface ChequeWithParty extends Cheque {
  partyName: string;
  /** The account it cleared into or out of (null until cleared). */
  accountName: string | null;
}

/** Tolerates a till's clock running slightly ahead of the server's. */
const CLOCK_SLACK_MS = 5 * 60_000;

async function findCheque(tx: Db, businessId: string, chequeId: string): Promise<Cheque> {
  const [cheque] = await tx
    .select()
    .from(cheques)
    .where(and(eq(cheques.id, chequeId), eq(cheques.businessId, businessId)));
  if (!cheque) throw new Error("Cheque not found.");
  return cheque;
}

export async function recordCheque(db: DbClient, ctx: { businessId: string }, rawInput: RecordChequeInput): Promise<Cheque> {
  const input = recordChequeSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const [party] = await tx
      .select({ id: parties.id })
      .from(parties)
      .where(and(eq(parties.id, input.partyId), eq(parties.businessId, ctx.businessId)));
    if (!party) throw new Error("Party not found.");
    // The same cheque entered twice would clear twice; a cancelled one may be entered again.
    const [duplicate] = await tx
      .select({ id: cheques.id })
      .from(cheques)
      .where(
        and(
          eq(cheques.businessId, ctx.businessId),
          eq(cheques.direction, input.direction),
          ne(cheques.status, "cancelled"),
          sql`LOWER(${cheques.number}) = ${input.number.toLowerCase()}`,
          sql`LOWER(${cheques.bank}) = ${input.bank.toLowerCase()}`,
        ),
      )
      .limit(1);
    if (duplicate) throw new Error(`Cheque ${input.number} (${input.bank}) is already recorded.`);
    return insertRow(tx, cheques, {
      businessId: ctx.businessId,
      partyId: input.partyId,
      direction: input.direction,
      number: input.number,
      bank: input.bank,
      amount: toPaisa(input.amount),
      chequeDate: input.chequeDate,
      note: input.note || null,
    });
  });
}

/** Received: they owe less and the account goes up. Given: we owe less and the account goes down. */
function chequeDeltas(direction: PaymentDirection, amount: number) {
  return direction === "in" ? { ledger: -amount, account: amount } : { ledger: amount, account: -amount };
}

export async function clearCheque(db: DbClient, ctx: { businessId: string }, rawInput: ClearChequeInput): Promise<Cheque> {
  const input = clearChequeSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const cheque = await findCheque(tx, ctx.businessId, input.chequeId);
    if (cheque.status === "cleared") throw new Error("This cheque is already cleared.");
    if (cheque.status === "bounced") throw new Error("This cheque bounced. Deposit it again before clearing it.");
    if (cheque.status === "cancelled") throw new Error("This cheque was cancelled.");
    // A cheque clears when the bank pays it: never in the future (the khata would show money not yet in).
    if (input.date > Date.now() + CLOCK_SLACK_MS) throw new Error("A cheque can't be marked cleared on a future date.");
    if (input.date < cheque.chequeDate) {
      throw new Error(`This cheque is dated ${dayLabel(cheque.chequeDate)}. It can be cleared on or after that day.`);
    }
    await openAccount(tx, ctx.businessId, input.accountId);

    const deltas = chequeDeltas(cheque.direction, cheque.amount);
    await tx.insert(ledgerEvents).values({
      businessId: ctx.businessId,
      partyId: cheque.partyId,
      amountDelta: deltas.ledger,
      refType: "cheque",
      refId: cheque.id,
      createdAt: input.date,
    });
    await tx.insert(accountLedger).values({
      businessId: ctx.businessId,
      accountId: input.accountId,
      amountDelta: deltas.account,
      reason: cheque.direction === "in" ? `Cheque ${cheque.number} received` : `Cheque ${cheque.number} paid`,
      refType: "cheque",
      refId: cheque.id,
      createdAt: input.date,
    });
    await postJournal(tx, {
      businessId: ctx.businessId,
      date: input.date,
      refType: "cheque",
      refId: cheque.id,
      fromLedgers: [{ refType: "cheque", refIds: [cheque.id] }],
    });
    return updateRow(tx, cheques, cheque.id, { status: "cleared", accountId: input.accountId, clearedAt: input.date });
  });
}

/** The cheque's clearings that aren't undone yet: each its khata and account row (one, or more when two devices cleared it offline). */
async function liveClearings(tx: Db, businessId: string, chequeId: string) {
  const entries = await tx
    .select()
    .from(ledgerEvents)
    .where(and(eq(ledgerEvents.businessId, businessId), eq(ledgerEvents.refType, "cheque"), eq(ledgerEvents.refId, chequeId)));
  const accountRows = await tx
    .select()
    .from(accountLedger)
    .where(and(eq(accountLedger.businessId, businessId), eq(accountLedger.refType, "cheque"), eq(accountLedger.refId, chequeId)));
  const ids = [...entries.map((e) => e.id), ...accountRows.map((a) => a.id)];
  if (!ids.length) return [];
  const reversed = new Set<string | null>();
  for (const ledger of [ledgerEvents, accountLedger] as (typeof ledgerEvents)[])
    for (const r of await tx
      .select({ refId: ledger.refId })
      .from(ledger)
      .where(and(eq(ledger.refType, "reversal"), inArray(ledger.refId, ids))))
      reversed.add(r.refId);
  // The two rows of one clearing are in one entry of the books.
  const posted = await tx
    .select({ rowId: journalLines.sourceRowId, entryId: journalLines.entryId })
    .from(journalLines)
    .where(inArray(journalLines.sourceRowId, ids));
  const booksEntry = new Map(posted.map((p) => [p.rowId, p.entryId]));
  const rows = accountRows.filter((a) => !reversed.has(a.id));
  return entries
    .filter((e) => !reversed.has(e.id))
    .flatMap((entry) => {
      const same = rows.findIndex((a) => booksEntry.get(a.id) === booksEntry.get(entry.id));
      const [accountRow] = rows.splice(Math.max(same, 0), 1);
      return accountRow ? [{ entry, accountRow }] : [];
    });
}

async function liveClearing(tx: Db, businessId: string, chequeId: string) {
  const [clearing] = await liveClearings(tx, businessId, chequeId);
  if (!clearing) throw new Error("Could not find this cheque's clearing entries.");
  return clearing;
}

/**
 * A cheque cleared on two devices while they were offline, or cleared on one and bounced or
 * cancelled on the other: the cheque's status (the later change) says whether its money is in.
 * Leaves one clearing for a cleared cheque and none otherwise. Returns what was done, for the
 * activity log; null when it already was so.
 */
export async function keepOneClearing(tx: Db, businessId: string, chequeId: string): Promise<string | null> {
  const cheque = await findCheque(tx, businessId, chequeId);
  const clearings = await liveClearings(tx, businessId, chequeId);
  const intoItsAccount = clearings.filter((c) => c.accountRow.accountId === cheque.accountId);
  const kept =
    cheque.status === "cleared"
      ? (intoItsAccount.find((c) => c.accountRow.createdAt === cheque.clearedAt) ?? intoItsAccount[0] ?? clearings[0])
      : undefined;
  const extra = clearings.filter((c) => c !== kept);
  if (!extra.length) return null;
  for (const { entry, accountRow } of extra) {
    const booksDate = await undoDate(tx, businessId, entry.createdAt);
    await reverseEntry(tx, businessId, entry, accountRow, Date.now(), cheque.id, booksDate);
    if (kept)
      await recordDeletion(tx, { businessId }, "cheque_clearing", entry.id, {
        reason: "duplicate",
        note: "Also cleared on another device.",
      });
  }
  return kept
    ? `Cheque ${cheque.number} was cleared on two devices. It is counted once.`
    : `Cheque ${cheque.number} was cleared on one device and changed on another. It is ${cheque.status} now, so its money was taken out.`;
}

/** The bank's charge for one bounce, added on two devices while they were offline: undoes this one. */
export async function undoExtraCharge(tx: Db, businessId: string, chargeId: string): Promise<string | null> {
  const [charge] = await tx
    .select()
    .from(ledgerEvents)
    .where(and(eq(ledgerEvents.id, chargeId), eq(ledgerEvents.businessId, businessId)));
  if (!charge?.refId) return null;
  const cheque = await findCheque(tx, businessId, charge.refId);
  await tx.insert(ledgerEvents).values({
    businessId,
    partyId: charge.partyId,
    amountDelta: -charge.amountDelta,
    ...reversalOf(businessId, charge.id),
  });
  await reverseJournal(tx, {
    businessId,
    date: await undoDate(tx, businessId, charge.createdAt),
    refTypes: ["cheque_charge"],
    refId: cheque.id,
    rowIds: [charge.id],
  });
  return `Cheque ${cheque.number} was marked bounced on two devices. The bank charge is counted once.`;
}

/** The bank returned it: undo the clearing (if it had cleared) and, optionally, charge the customer the bank's fee. */
export async function bounceCheque(db: DbClient, ctx: { businessId: string }, rawInput: BounceChequeInput): Promise<Cheque> {
  const input = bounceChequeSchema.parse(rawInput);
  return withTransaction(db, async (tx) => {
    const cheque = await findCheque(tx, ctx.businessId, input.chequeId);
    if (cheque.status === "bounced") throw new Error("This cheque is already marked bounced.");
    if (cheque.status === "cancelled") throw new Error("This cheque was cancelled.");
    if (input.charge && cheque.direction !== "in") throw new Error("Bounce charges can only be added for cheques you received.");

    if (cheque.status === "cleared") {
      const { entry, accountRow } = await liveClearing(tx, ctx.businessId, cheque.id);
      await reverseEntry(tx, ctx.businessId, entry, accountRow, input.date, cheque.id);
    }
    if (input.charge) {
      await tx.insert(ledgerEvents).values({
        businessId: ctx.businessId,
        partyId: cheque.partyId,
        amountDelta: toPaisa(input.charge),
        refType: "cheque_charge",
        refId: cheque.id,
        note: input.reason || null,
        createdAt: input.date,
      });
      // The bank's fee passed on to the customer: income that pays for the bank's charge.
      await postJournal(tx, {
        businessId: ctx.businessId,
        date: input.date,
        refType: "cheque_charge",
        refId: cheque.id,
        fromLedgers: [{ refType: "cheque_charge", refIds: [cheque.id] }],
        lines: [{ account: "other_income", amount: -toPaisa(input.charge) }],
      });
    }
    return updateRow(tx, cheques, cheque.id, { status: "bounced", bouncedAt: input.date, bounceReason: input.reason || null });
  });
}

/** A bounced cheque presented to the bank again: back to waiting. */
export async function redepositCheque(db: DbClient, ctx: { businessId: string }, chequeId: string): Promise<Cheque> {
  return withTransaction(db, async (tx) => {
    const cheque = await findCheque(tx, ctx.businessId, String(chequeId));
    if (cheque.status !== "bounced") throw new Error("Only a bounced cheque can be deposited again.");
    return updateRow(tx, cheques, cheque.id, { status: "pending" });
  });
}

/**
 * Returned to the party, or our own cheque torn up. Nothing was posted while it waited, so nothing
 * to undo; who and why are kept (plans/research/bills.md "Deleted bills", step 4).
 */
export async function cancelCheque(
  db: DbClient,
  ctx: DeleteContext,
  chequeId: string,
  rawWhy: DeleteReasonInput,
): Promise<Cheque> {
  const why = deleteReasonSchema.parse(rawWhy);
  return withTransaction(db, async (tx) => {
    const cheque = await findCheque(tx, ctx.businessId, String(chequeId));
    if (cheque.status === "cleared")
      throw new Error(
        "A cleared cheque can't be cancelled. Undo its clearing first, or mark it bounced if the bank returned it.",
      );
    if (cheque.status === "cancelled") throw new Error("This cheque is already cancelled.");
    await recordDeletion(tx, ctx, "cheque", cheque.id, why);
    return updateRow(tx, cheques, cheque.id, { status: "cancelled" });
  });
}

/**
 * Cleared by mistake (wrong amount, wrong customer, not really cleared): the khata and the account
 * go back and the cheque waits again. Not a bounce: nothing is added to the customer's record.
 * Refused when the clearing day is in a closed month.
 */
export async function undoChequeClearing(
  db: DbClient,
  ctx: DeleteContext,
  chequeId: string,
  rawWhy: DeleteReasonInput,
): Promise<Cheque> {
  const why = deleteReasonSchema.parse(rawWhy);
  return withTransaction(db, async (tx) => {
    const cheque = await findCheque(tx, ctx.businessId, String(chequeId));
    if (cheque.status !== "cleared") throw new Error("Only a cleared cheque's clearing can be undone.");
    await refuseIfClosed(tx, ctx.businessId, cheque.clearedAt ?? Date.now(), "this cheque's clearing");
    const { entry, accountRow } = await liveClearing(tx, ctx.businessId, cheque.id);
    await reverseEntry(tx, ctx.businessId, entry, accountRow, Date.now(), cheque.id, "original");
    // A cheque can clear more than once (clear, bounce, clear again): the record is per clearing.
    await recordDeletion(tx, ctx, "cheque_clearing", entry.id, why);
    return updateRow(tx, cheques, cheque.id, { status: "pending", accountId: null, clearedAt: null });
  });
}

export interface ListChequesInput {
  partyId?: string;
  status?: ChequeStatus;
}

/** Soonest cheque date first: the order they go to the bank. */
export async function listCheques(db: DbClient, businessId: string, input: ListChequesInput = {}): Promise<ChequeWithParty[]> {
  const rows = await db
    .select({ cheque: cheques, partyName: parties.name, accountName: accounts.name })
    .from(cheques)
    .innerJoin(parties, eq(parties.id, cheques.partyId))
    .leftJoin(accounts, eq(accounts.id, cheques.accountId))
    .where(
      and(
        eq(cheques.businessId, businessId),
        input.partyId ? eq(cheques.partyId, input.partyId) : undefined,
        input.status ? eq(cheques.status, input.status) : undefined,
      ),
    )
    .orderBy(asc(cheques.chequeDate), asc(cheques.createdAt), asc(cheques.id));
  return rows.map((r) => ({ ...r.cheque, partyName: r.partyName, accountName: r.accountName }));
}

/** Paisa in received cheques still waiting to clear, per party: they've paid, the money just isn't in yet. */
export async function pendingChequesByParty(db: DbClient, businessId: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ partyId: cheques.partyId, total: sql<number>`COALESCE(SUM(${cheques.amount}), 0)` })
    .from(cheques)
    .where(and(eq(cheques.businessId, businessId), eq(cheques.direction, "in"), eq(cheques.status, "pending")))
    .groupBy(cheques.partyId);
  return new Map(rows.map((r) => [r.partyId, Number(r.total)]));
}

export interface ChequeBatchResult {
  done: Cheque[];
  /** Left as they were, with the reason (e.g. dated after the chosen day, already cleared). */
  skipped: { id: string; number: string; reason: string }[];
}

/**
 * Many cheques at once: each one is tried in its own savepoint, so one that can't change (a later
 * date, already cleared) is skipped with its reason and the rest still go through.
 */
async function eachCheque(
  db: DbClient,
  businessId: string,
  chequeIds: string[],
  change: (tx: Db, chequeId: string) => Promise<Cheque>,
): Promise<ChequeBatchResult> {
  return withTransaction(db, async (tx) => {
    const own = await tx
      .select({ id: cheques.id, number: cheques.number })
      .from(cheques)
      .where(and(eq(cheques.businessId, businessId), inArray(cheques.id, chequeIds)));
    const result: ChequeBatchResult = { done: [], skipped: [] };
    for (const { id, number } of own) {
      try {
        result.done.push(await change(tx, id));
      } catch (e) {
        result.skipped.push({ id, number, reason: e instanceof Error ? e.message : String(e) });
      }
    }
    return result;
  });
}

export async function clearCheques(
  db: DbClient,
  ctx: { businessId: string },
  rawInput: ClearChequesInput,
): Promise<ChequeBatchResult> {
  const { chequeIds, ...rest } = clearChequesSchema.parse(rawInput);
  return eachCheque(db, ctx.businessId, chequeIds, (tx, chequeId) => clearCheque(tx, ctx, { chequeId, ...rest }));
}

export async function bounceCheques(
  db: DbClient,
  ctx: { businessId: string },
  rawInput: BounceChequesInput,
): Promise<ChequeBatchResult> {
  const { chequeIds, ...rest } = bounceChequesSchema.parse(rawInput);
  return eachCheque(db, ctx.businessId, chequeIds, (tx, chequeId) => bounceCheque(tx, ctx, { chequeId, ...rest }));
}
