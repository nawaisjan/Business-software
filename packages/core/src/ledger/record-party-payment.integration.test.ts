import { describe, it, expect, beforeEach } from "vitest";
import { businesses, accounts, ledgerEvents } from "@business-suite/db/schema";
import { eq } from "drizzle-orm";
import { createTestDb } from "../test-utils/create-test-db";
import { createParty } from "./create-party";
import { recordPartyPayment, editPartyPayment, deletePartyPayment } from "./record-party-payment";
import { getPartyBalance } from "./get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";
import { getPartyStatement } from "../reports/get-party-statement";
import { insertRow } from "../lib/db";

describe("recordPartyPayment (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let accountId: string;

  beforeEach(async () => {
    db = await createTestDb();
    const business = await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" });
    businessId = business!.id;
    const account = await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" });
    accountId = account!.id;
  });

  it("'in' (You Got) reduces the party's balance and increases the account's", async () => {
    const party = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 1000 });
    expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(100000);

    await recordPartyPayment(
      db,
      { businessId },
      {
        partyId: party.id,
        accountId,
        direction: "in",
        amount: 300,
        date: Date.now(),
      },
    );

    expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(70000);
    expect(await getAccountBalance(db, { businessId, accountId })).toBe(30000);
  });

  it("'out' (You Gave) increases the party's balance and decreases the account's", async () => {
    const party = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });

    await recordPartyPayment(
      db,
      { businessId },
      {
        partyId: party.id,
        accountId,
        direction: "out",
        amount: 500,
        date: Date.now(),
      },
    );

    expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(50000);
    expect(await getAccountBalance(db, { businessId, accountId })).toBe(-50000);
  });

  it("rejects a non-positive amount", async () => {
    await expect(
      recordPartyPayment(
        db,
        { businessId },
        {
          partyId: "whatever",
          accountId,
          direction: "in",
          amount: 0,
          date: Date.now(),
        },
      ),
    ).rejects.toThrow();
  });

  describe("editPartyPayment", () => {
    it("reverses the original entry and posts a fresh corrected one, never mutating the original row", async () => {
      const party = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });
      const original = await recordPartyPayment(
        db,
        { businessId },
        {
          partyId: party.id,
          accountId,
          direction: "in",
          amount: 300,
          date: Date.now(),
        },
      );
      expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(-30000);

      await editPartyPayment(
        db,
        { businessId },
        {
          entryId: original.id,
          partyId: party.id,
          accountId,
          direction: "in",
          amount: 500,
          date: Date.now(),
        },
      );

      // Net effect matches the corrected amount...
      expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(-50000);
      expect(await getAccountBalance(db, { businessId, accountId })).toBe(50000);

      // ...and the original row is untouched — there are now 3 ledger events total
      // (original + reversal + corrected), not 1 mutated row.
      const allEvents = await db.select().from(ledgerEvents).where(eq(ledgerEvents.partyId, party.id));
      expect(allEvents).toHaveLength(3);
      const untouchedOriginal = allEvents.find((e) => e.id === original.id);
      expect(untouchedOriginal?.amountDelta).toBe(-30000);
    });

    it("refuses to edit a sale/purchase-linked ledger entry", async () => {
      const party = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });
      const saleEvent = await insertRow(db, ledgerEvents, { businessId, partyId: party.id, amountDelta: 10000, refType: "sale", refId: "sale-1" });

      await expect(
        editPartyPayment(
          db,
          { businessId },
          {
            entryId: saleEvent!.id,
            partyId: party.id,
            accountId,
            direction: "in",
            amount: 100,
            date: Date.now(),
          },
        ),
      ).rejects.toThrow();
    });
  });

  describe("deletePartyPayment", () => {
    it("nets the party and account balance back to zero via a reversal, without deleting the row", async () => {
      const party = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });
      const entry = await recordPartyPayment(
        db,
        { businessId },
        {
          partyId: party.id,
          accountId,
          direction: "out",
          amount: 400,
          date: Date.now(),
        },
      );
      expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(40000);

      await deletePartyPayment(db, { businessId }, entry.id);

      expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(0);
      expect(await getAccountBalance(db, { businessId, accountId })).toBe(0);
      const allEvents = await db.select().from(ledgerEvents).where(eq(ledgerEvents.partyId, party.id));
      expect(allEvents).toHaveLength(2);
    });

    it("refuses to reverse the same entry twice — a real bug this test exists specifically to catch", async () => {
      const party = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });
      const entry = await recordPartyPayment(
        db,
        { businessId },
        {
          partyId: party.id,
          accountId,
          direction: "out",
          amount: 400,
          date: Date.now(),
        },
      );

      await deletePartyPayment(db, { businessId }, entry.id);
      expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(0);

      // Deleting again must not silently un-reverse the first correction.
      await expect(deletePartyPayment(db, { businessId }, entry.id)).rejects.toThrow();
      expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(0);
    });
  });
  it("saves the payment note and the statement returns its account and note", async () => {
    const party = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });
    const entry = await recordPartyPayment(
      db,
      { businessId },
      {
        partyId: party.id,
        accountId,
        direction: "in",
        amount: 250,
        notes: "Paid for last week's milk",
        date: Date.now(),
      },
    );

    const statement = await getPartyStatement(db, { businessId, partyId: party.id, dateStart: 0, dateEnd: Date.now() + 1000 });
    const row = statement.rows.find((r) => r.id === entry.id)!;
    expect(row.note).toBe("Paid for last week's milk");
    expect(row.accountId).toBe(accountId);
    // Opening-balance and other non-payment rows carry no account.
    expect(statement.rows.filter((r) => r.id !== entry.id).every((r) => r.accountId === null)).toBe(true);
  });

  it("editing keeps the original date, the chosen account and the new note; balances stay correct", async () => {
    const bank = await insertRow(db, accounts, { businessId, name: "Meezan Bank", type: "bank" });
    const party = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 1000 });
    const originalDate = new Date(2026, 0, 10).getTime();
    const entry = await recordPartyPayment(
      db,
      { businessId },
      {
        partyId: party.id,
        accountId: bank!.id,
        direction: "in",
        amount: 300,
        notes: "first",
        date: originalDate,
      },
    );

    const edited = await editPartyPayment(
      db,
      { businessId },
      {
        entryId: entry.id,
        partyId: party.id,
        accountId: bank!.id,
        direction: "in",
        amount: 400,
        notes: "corrected",
        date: originalDate,
      },
    );

    expect(edited.createdAt).toBe(originalDate);
    expect(edited.note).toBe("corrected");
    expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(60000);
    expect(await getAccountBalance(db, { businessId, accountId: bank!.id })).toBe(40000);
    expect(await getAccountBalance(db, { businessId, accountId })).toBe(0);

    const statement = await getPartyStatement(db, { businessId, partyId: party.id, dateStart: 0, dateEnd: Date.now() + 1000 });
    expect(statement.rows.find((r) => r.id === edited.id)?.accountId).toBe(bank!.id);
  });

  it("a payment without a note stores null, not an empty string", async () => {
    const party = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });
    const entry = await recordPartyPayment(
      db,
      { businessId },
      {
        partyId: party.id,
        accountId,
        direction: "out",
        amount: 50,
        notes: "   ",
        date: Date.now(),
      },
    );
    expect(entry.note).toBeNull();
  });
});
