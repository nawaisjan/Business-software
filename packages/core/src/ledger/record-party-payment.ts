import { eq, and, inArray } from "drizzle-orm";
import { ledgerEvents, accountLedger, journalEntries, type DbClient } from "@business-suite/db";
import { formatMoney, toPaisa } from "@business-suite/types";
import {
  newPartyPaymentSchema,
  editPartyPaymentSchema,
  type RecordPartyPaymentInput,
  type EditPartyPaymentInput,
} from "../validation/party.schema";
import { withTransaction, insertRow, type Db } from "../lib/db";
import { reversalOf } from "../lib/fixed-id";
import { postJournal, reverseJournal } from "../books/post-journal";
import { undoDate } from "../books/month-lock";
import { getPartyBalance } from "./get-party-balance";
import { openAccount } from "../lib/owned";
import { linkPaymentToBills } from "./bill-matching";
import type { DeleteReasonInput } from "../validation/delete.schema";
import { markRemade, recordDeletion, refuseIfClosed, type DeleteContext } from "../deletions/deletions";

export interface RecordPartyPaymentContext {
  businessId: string;
  /** The till's branch: cash goes only into its own drawer. */
  branchId?: string;
}

interface PaymentPairInput {
  partyId: string;
  accountId: string;
  ledgerDelta: number;
  accountDelta: number;
  reason: string;
  date: number;
  note?: string;
  /** Paisa, > 0 when settled with a discount; same sign as ledgerDelta when posted. */
  discount?: number;
  /** Which bills it's for (rupees from the form). */
  links?: { billId: string; amount: number }[];
  /** An edit: the entry this one replaces. */
  replacesId?: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function insertPaymentPair(tx: any, businessId: string, input: PaymentPairInput, branchId?: string) {
  await openAccount(tx, businessId, input.accountId, branchId);
  const entry = await insertRow(tx, ledgerEvents, {
    businessId,
    partyId: input.partyId,
    amountDelta: input.ledgerDelta,
    refType: "payment",
    note: input.note || null,
    replacesId: input.replacesId ?? null,
    createdAt: input.date,
  });

  await tx.insert(accountLedger).values({
    businessId,
    accountId: input.accountId,
    amountDelta: input.accountDelta,
    reason: input.reason,
    refType: "payment",
    refId: entry.id,
    createdAt: input.date,
  });

  if (input.discount) {
    // Checked after the payment is on the khata: the discount may clear what's left, not more.
    const balance = await getPartyBalance(tx, { businessId, partyId: input.partyId });
    const stillOwed = input.ledgerDelta < 0 ? balance : -balance;
    if (input.discount > Math.max(0, stillOwed)) {
      throw new Error(`The discount can't be more than ${formatMoney(Math.max(0, stillOwed))} still owed after this payment.`);
    }
    await tx.insert(ledgerEvents).values({
      businessId,
      partyId: input.partyId,
      amountDelta: Math.sign(input.ledgerDelta) * input.discount,
      refType: "settlement_discount",
      refId: entry.id,
      createdAt: input.date,
    });
  }
  await linkPaymentToBills(
    tx,
    businessId,
    {
      entryId: entry.id,
      partyId: input.partyId,
      direction: input.ledgerDelta < 0 ? "in" : "out",
      amount: Math.abs(input.ledgerDelta) + (input.discount ?? 0),
    },
    (input.links ?? []).map((l) => ({ billId: l.billId, amount: toPaisa(l.amount) })),
  );
  // The books: the money and the khata as written; a discount given is a cost, one received is income.
  await postJournal(tx, {
    businessId,
    date: input.date,
    refType: "party_payment",
    refId: entry.id,
    fromLedgers: [
      { rowIds: [entry.id] },
      { refType: "payment", refIds: [entry.id] },
      { refType: "settlement_discount", refIds: [entry.id] },
    ],
    lines: input.discount
      ? [
          input.ledgerDelta < 0
            ? { account: "discount_allowed", amount: input.discount }
            : { account: "discount_received", amount: -input.discount },
        ]
      : [],
  });
  return entry;
}

function directionToDeltas(direction: "in" | "out", amountPaisa: number) {
  return {
    ledgerDelta: direction === "in" ? -amountPaisa : amountPaisa,
    accountDelta: direction === "in" ? amountPaisa : -amountPaisa,
  };
}

function paymentReason(direction: "in" | "out") {
  return direction === "in" ? "Payment received from party" : "Payment given to party";
}

/**
 * "in" (business received cash from the party) reduces what they owe — same negative
 * ledger / positive account direction as the payment sub-entry inside createSale.
 * "out" (business handed cash to the party) increases what they owe — same positive
 * ledger / negative account direction as the payment sub-entry inside createPurchase.
 * Both ledgers move together in one transaction, exactly like createSale/createPurchase.
 */
export async function recordPartyPayment(db: DbClient, ctx: RecordPartyPaymentContext, rawInput: RecordPartyPaymentInput) {
  const input = newPartyPaymentSchema.parse(rawInput);
  const { ledgerDelta, accountDelta } = directionToDeltas(input.direction, toPaisa(input.amount));

  return withTransaction(db, async (tx) => {
    const saved = await insertPaymentPair(
      tx,
      ctx.businessId,
      {
        partyId: input.partyId,
        accountId: input.accountId,
        ledgerDelta,
        accountDelta,
        reason: paymentReason(input.direction),
        date: input.date,
        note: input.notes,
        discount: input.discount ? toPaisa(input.discount) : undefined,
        links: input.links,
      },
      ctx.branchId,
    );
    if (input.remadeFromId) await markRemade(tx, ctx.businessId, "party_payment", input.remadeFromId, saved.id);
    return saved;
  });
}

/**
 * Both edit and delete work the same way: post a reversal pair that exactly negates
 * the original entry's ledger + account rows (tagged refType "reversal", refId
 * pointing back at what it reverses), never touching the original rows. Edit then
 * also inserts a fresh corrected pair, same as a brand-new recordPartyPayment call.
 * This is the only way to correct a mistake without breaking the append-only /
 * offline-sync-safety guarantee the whole ledger design depends on.
 */
export async function reverseEntry(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tx: any,
  businessId: string,
  original: { id: string; partyId: string; amountDelta: number },
  originalAccountRow: { id: string; accountId: string; amountDelta: number },
  date: number,
  /** The document the books posted it under, when not the khata row itself (a cheque). */
  journalRefId?: string,
  /** The books' date: `date` for something that happened later (an edit, a bounce), "original" for a delete. */
  booksDate: number | "original" = date,
) {
  await tx.insert(ledgerEvents).values({
    businessId,
    partyId: original.partyId,
    amountDelta: -original.amountDelta,
    ...reversalOf(businessId, original.id),
    createdAt: date,
  });

  await tx.insert(accountLedger).values({
    businessId,
    accountId: originalAccountRow.accountId,
    amountDelta: -originalAccountRow.amountDelta,
    reason: "Correction reversal",
    ...reversalOf(businessId, originalAccountRow.id),
    createdAt: date,
  });

  // A settlement discount belongs to its payment: undoing the payment undoes the discount.
  const discounts = await tx
    .select()
    .from(ledgerEvents)
    .where(
      and(
        eq(ledgerEvents.businessId, businessId),
        eq(ledgerEvents.refType, "settlement_discount"),
        eq(ledgerEvents.refId, original.id),
      ),
    );
  for (const d of discounts) {
    await tx
      .insert(ledgerEvents)
      .values({ businessId, partyId: d.partyId, amountDelta: -d.amountDelta, ...reversalOf(businessId, d.id), createdAt: date });
  }
  // The books: undo what the payment (or the cheque clearing) posted.
  await reverseJournal(tx, {
    businessId,
    date: booksDate,
    refTypes: ["party_payment", "cheque"],
    refId: journalRefId ?? original.id,
    rowIds: [original.id, originalAccountRow.id],
  });
}

async function findPaymentPair(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tx: any,
  businessId: string,
  entryId: string,
) {
  const original = (
    await tx
      .select()
      .from(ledgerEvents)
      .where(and(eq(ledgerEvents.id, entryId), eq(ledgerEvents.businessId, businessId)))
  )[0];

  if (!original) {
    throw new Error("Ledger entry not found.");
  }
  if (original.refType !== "payment") {
    throw new Error(
      "Only standalone payments (You Gave / You Got) can be edited or deleted, not sale/purchase/opening-balance entries.",
    );
  }

  // Server-side enforcement of the same rule the UI already hides already-reversed
  // rows behind: without this, calling edit/delete twice on the same entry would
  // reverse it a second time, silently un-reversing the first correction.
  const existingReversal = (
    await tx
      .select()
      .from(ledgerEvents)
      .where(and(eq(ledgerEvents.refType, "reversal"), eq(ledgerEvents.refId, entryId)))
  )[0];

  if (existingReversal) {
    throw new Error("This payment has already been edited or deleted.");
  }

  const originalAccountRow = (
    await tx
      .select()
      .from(accountLedger)
      .where(and(eq(accountLedger.refType, "payment"), eq(accountLedger.refId, entryId)))
  )[0];

  if (!originalAccountRow) {
    throw new Error("Could not find the matching account entry for this payment.");
  }

  return { original, originalAccountRow };
}

export async function editPartyPayment(db: DbClient, ctx: RecordPartyPaymentContext, rawInput: EditPartyPaymentInput) {
  const { entryId, ...rest } = editPartyPaymentSchema.parse(rawInput);
  const { ledgerDelta, accountDelta } = directionToDeltas(rest.direction, toPaisa(rest.amount));

  return withTransaction(db, async (tx) => {
    const { original, originalAccountRow } = await findPaymentPair(tx, ctx.businessId, entryId);
    await reverseEntry(tx, ctx.businessId, original, originalAccountRow, rest.date);

    return insertPaymentPair(
      tx,
      ctx.businessId,
      {
        partyId: rest.partyId,
        accountId: rest.accountId,
        ledgerDelta,
        accountDelta,
        reason: paymentReason(rest.direction),
        date: rest.date,
        note: rest.notes,
        discount: rest.discount ? toPaisa(rest.discount) : undefined,
        links: rest.links,
        replacesId: entryId,
      },
      ctx.branchId,
    );
  });
}

/**
 * Deletes a wrong You gave / You got (plans/research/bills.md "Deleted bills"): reversal rows put
 * the khata and the money back; the entry stays, with who deleted it and why.
 */
export async function deletePartyPayment(db: DbClient, ctx: DeleteContext, entryId: string, why: DeleteReasonInput) {
  return withTransaction(db, async (tx) => {
    const { original, originalAccountRow } = await findPaymentPair(tx, ctx.businessId, entryId);
    await refuseIfClosed(tx, ctx.businessId, original.createdAt, "this entry");
    await reverseEntry(tx, ctx.businessId, original, originalAccountRow, Date.now(), undefined, "original");
    await recordDeletion(tx, ctx, "party_payment", entryId, why);
    return { reversed: true as const };
  });
}

/**
 * A payment edited on two devices while they were offline has two new entries. The one made last
 * stays and the others are undone. Returns what was done, for the activity log; null when only one stands.
 */
export async function keepOnePaymentEdit(tx: Db, businessId: string, entryId: string): Promise<string | null> {
  const edits: { id: string; amount: number; date: number }[] = [];
  for (let from = [entryId]; from.length;) {
    const next = await tx
      .select({ id: ledgerEvents.id, amount: ledgerEvents.amountDelta, date: ledgerEvents.createdAt })
      .from(ledgerEvents)
      .where(and(eq(ledgerEvents.businessId, businessId), inArray(ledgerEvents.replacesId, from)));
    edits.push(...next);
    from = next.map((e) => e.id);
  }
  if (edits.length < 2) return null;
  const ids = edits.map((e) => e.id);
  const undone = await tx
    .select({ id: ledgerEvents.refId })
    .from(ledgerEvents)
    .where(and(eq(ledgerEvents.refType, "reversal"), inArray(ledgerEvents.refId, ids)));
  // The entry's own date is the one the user chose; the books know when it was made.
  const made = await tx
    .select({ id: journalEntries.refId, at: journalEntries.createdAt })
    .from(journalEntries)
    .where(and(eq(journalEntries.refType, "party_payment"), inArray(journalEntries.refId, ids)));
  const madeAt = new Map(made.map((m) => [m.id, m.at]));
  const [kept, ...extra] = edits
    .filter((e) => !undone.some((u) => u.id === e.id))
    .sort((a, b) => (madeAt.get(b.id) ?? 0) - (madeAt.get(a.id) ?? 0) || (a.id < b.id ? -1 : 1));
  if (!kept || !extra.length) return null;
  const rupees = (e: { amount: number }) => formatMoney(Math.abs(e.amount));
  for (const edit of extra) {
    const { original, originalAccountRow } = await findPaymentPair(tx, businessId, edit.id);
    const booksDate = await undoDate(tx, businessId, edit.date);
    await reverseEntry(tx, businessId, original, originalAccountRow, Date.now(), undefined, booksDate);
    const note = `Also changed on another device. ${rupees(kept)} was kept.`;
    await recordDeletion(tx, { businessId }, "party_payment", edit.id, { reason: "duplicate", note });
  }
  return `A khata payment was changed on two devices. ${rupees(kept)} was kept, ${extra.map(rupees).join(" and ")} was removed.`;
}
