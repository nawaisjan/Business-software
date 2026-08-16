import { eq, and } from "drizzle-orm";
import { ledgerEvents, accountLedger, type DbClient } from "@business-suite/db";
import { toPaisa } from "@business-suite/types";
import {
  recordPartyPaymentSchema,
  editPartyPaymentSchema,
  type RecordPartyPaymentInput,
  type EditPartyPaymentInput,
} from "../validation/party.schema";

export interface RecordPartyPaymentContext {
  businessId: string;
}

interface PaymentPairInput {
  partyId: string;
  accountId: string;
  ledgerDelta: number;
  accountDelta: number;
  reason: string;
  date: number;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function insertPaymentPair(tx: any, businessId: string, input: PaymentPairInput) {
  const entry = tx
    .insert(ledgerEvents)
    .values({
      businessId,
      partyId: input.partyId,
      amountDelta: input.ledgerDelta,
      refType: "payment",
      createdAt: input.date,
    })
    .returning()
    .get();

  tx.insert(accountLedger)
    .values({
      businessId,
      accountId: input.accountId,
      amountDelta: input.accountDelta,
      reason: input.reason,
      refType: "payment",
      refId: entry.id,
      createdAt: input.date,
    })
    .run();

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
export function recordPartyPayment(db: DbClient, ctx: RecordPartyPaymentContext, rawInput: RecordPartyPaymentInput) {
  const input = recordPartyPaymentSchema.parse(rawInput);
  const { ledgerDelta, accountDelta } = directionToDeltas(input.direction, toPaisa(input.amount));

  return db.transaction((tx) =>
    insertPaymentPair(tx, ctx.businessId, {
      partyId: input.partyId,
      accountId: input.accountId,
      ledgerDelta,
      accountDelta,
      reason: paymentReason(input.direction),
      date: input.date,
    }),
  );
}

/**
 * Both edit and delete work the same way: post a reversal pair that exactly negates
 * the original entry's ledger + account rows (tagged refType "reversal", refId
 * pointing back at what it reverses), never touching the original rows. Edit then
 * also inserts a fresh corrected pair, same as a brand-new recordPartyPayment call.
 * This is the only way to correct a mistake without breaking the append-only /
 * offline-sync-safety guarantee the whole ledger design depends on.
 */
function reverseEntry(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tx: any,
  businessId: string,
  original: { id: string; partyId: string; amountDelta: number },
  originalAccountRow: { id: string; accountId: string; amountDelta: number },
  date: number,
) {
  tx.insert(ledgerEvents)
    .values({
      businessId,
      partyId: original.partyId,
      amountDelta: -original.amountDelta,
      refType: "reversal",
      refId: original.id,
      createdAt: date,
    })
    .run();

  tx.insert(accountLedger)
    .values({
      businessId,
      accountId: originalAccountRow.accountId,
      amountDelta: -originalAccountRow.amountDelta,
      reason: "Correction reversal",
      refType: "reversal",
      refId: originalAccountRow.id,
      createdAt: date,
    })
    .run();
}

function findPaymentPair(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tx: any,
  businessId: string,
  entryId: string,
) {
  const original = tx
    .select()
    .from(ledgerEvents)
    .where(and(eq(ledgerEvents.id, entryId), eq(ledgerEvents.businessId, businessId)))
    .get();

  if (!original) {
    throw new Error("Ledger entry not found.");
  }
  if (original.refType !== "payment") {
    throw new Error("Only standalone payments (You Gave / You Got) can be edited or deleted, not sale/purchase/opening-balance entries.");
  }

  // Server-side enforcement of the same rule the UI already hides already-reversed
  // rows behind: without this, calling edit/delete twice on the same entry would
  // reverse it a second time, silently un-reversing the first correction.
  const existingReversal = tx
    .select()
    .from(ledgerEvents)
    .where(and(eq(ledgerEvents.refType, "reversal"), eq(ledgerEvents.refId, entryId)))
    .get();

  if (existingReversal) {
    throw new Error("This payment has already been edited or deleted.");
  }

  const originalAccountRow = tx
    .select()
    .from(accountLedger)
    .where(and(eq(accountLedger.refType, "payment"), eq(accountLedger.refId, entryId)))
    .get();

  if (!originalAccountRow) {
    throw new Error("Could not find the matching account entry for this payment.");
  }

  return { original, originalAccountRow };
}

export function editPartyPayment(db: DbClient, ctx: RecordPartyPaymentContext, rawInput: EditPartyPaymentInput) {
  const { entryId, ...rest } = editPartyPaymentSchema.parse(rawInput);
  const { ledgerDelta, accountDelta } = directionToDeltas(rest.direction, toPaisa(rest.amount));

  return db.transaction((tx) => {
    const { original, originalAccountRow } = findPaymentPair(tx, ctx.businessId, entryId);
    reverseEntry(tx, ctx.businessId, original, originalAccountRow, rest.date);

    return insertPaymentPair(tx, ctx.businessId, {
      partyId: rest.partyId,
      accountId: rest.accountId,
      ledgerDelta,
      accountDelta,
      reason: paymentReason(rest.direction),
      date: rest.date,
    });
  });
}

export function deletePartyPayment(db: DbClient, ctx: RecordPartyPaymentContext, entryId: string) {
  return db.transaction((tx) => {
    const { original, originalAccountRow } = findPaymentPair(tx, ctx.businessId, entryId);
    reverseEntry(tx, ctx.businessId, original, originalAccountRow, Date.now());
    return { reversed: true };
  });
}
