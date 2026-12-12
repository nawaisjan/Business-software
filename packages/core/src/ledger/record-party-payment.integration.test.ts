import { describe, it, expect, beforeEach } from "vitest";
import { businesses, accounts, ledgerEvents, users } from "@business-suite/db/schema";
import { updateBooksSettings } from "../books/month-lock";
import { listDeletedPartyPayments } from "./deleted-payments";
import { getVoidsAndReturns } from "../books/more-reports";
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
      const saleEvent = await insertRow(db, ledgerEvents, {
        businessId,
        partyId: party.id,
        amountDelta: 10000,
        refType: "sale",
        refId: "sale-1",
      });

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

      await deletePartyPayment(db, { businessId }, entry.id, { reason: "mistake" });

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

      await deletePartyPayment(db, { businessId }, entry.id, { reason: "mistake" });
      expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(0);

      // Deleting again must not silently un-reverse the first correction.
      await expect(deletePartyPayment(db, { businessId }, entry.id, { reason: "mistake" })).rejects.toThrow();
      expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(0);
    });

    it("leaves the khata as if it was never made, keeps who and why, and can be made again once", async () => {
      const DAY = 86_400_000;
      const sana = (await insertRow(db, users, { businessId, name: "Sana", role: "admin", pinHash: "x" }))!.id;
      const party = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 1000 });
      const t0 = Date.now() - 10 * DAY;
      const pay = (amount: number, date: number, discount?: number) =>
        recordPartyPayment(db, { businessId }, { partyId: party.id, accountId, direction: "in", amount, date, discount });
      const wrong = await pay(300, t0, 50);
      await pay(100, t0 + DAY);
      await deletePartyPayment(db, { businessId, userId: sana }, wrong.id, { reason: "duplicate" });

      // The deleted payment, its discount and both undo rows are gone; the balances still add up,
      // also when the statement starts between the payment and its delete.
      const all = await getPartyStatement(db, { businessId, partyId: party.id, dateStart: 0, dateEnd: Date.now() + DAY });
      // (The opening balance row is dated today, when the party was added.)
      expect(all.rows.map((r) => [r.refType, r.amountDelta])).toEqual([
        ["payment", -10000],
        ["opening_balance", 100000],
      ]);
      expect(all.closingBalance).toBe(90000);
      const later = await getPartyStatement(db, {
        businessId,
        partyId: party.id,
        dateStart: t0 + DAY / 2,
        dateEnd: Date.now() + DAY,
      });
      expect([later.openingBalance, later.closingBalance]).toEqual([0, 90000]);

      const [gone, ...rest] = await listDeletedPartyPayments(db, { businessId, partyId: party.id });
      expect(rest).toEqual([]);
      expect(gone).toMatchObject({ id: wrong.id, amountDelta: -30000, discount: 5000, accountName: "Cash In Hand" });
      expect(gone!.deleted).toEqual({ byName: "Sana", reason: "duplicate", note: null, remadeAsId: null });

      const again = await recordPartyPayment(
        db,
        { businessId },
        { partyId: party.id, accountId, direction: "in", amount: 300, date: Date.now(), remadeFromId: wrong.id },
      );
      expect((await listDeletedPartyPayments(db, { businessId, partyId: party.id }))[0]!.deleted.remadeAsId).toBe(again.id);
      await expect(
        recordPartyPayment(
          db,
          { businessId },
          { partyId: party.id, accountId, direction: "in", amount: 1, date: Date.now(), remadeFromId: wrong.id },
        ),
      ).rejects.toThrow(/already made again/);
      expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(60000);
      expect(await getVoidsAndReturns(db, businessId, { start: 0, end: Date.now() + 1000 })).toEqual([
        expect.objectContaining({
          kind: "payment",
          partyName: "Ali",
          amount: 30000,
          byName: "Sana",
          why: { reason: "duplicate", note: null },
        }),
      ]);
    });

    it("an edited payment shows once, as it is now", async () => {
      const party = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });
      const entry = await recordPartyPayment(
        db,
        { businessId },
        { partyId: party.id, accountId, direction: "out", amount: 400, date: Date.now() },
      );
      await editPartyPayment(
        db,
        { businessId },
        { entryId: entry.id, partyId: party.id, accountId, direction: "out", amount: 450, date: entry.createdAt },
      );
      const statement = await getPartyStatement(db, { businessId, partyId: party.id, dateStart: 0, dateEnd: Date.now() + 1000 });
      expect(statement.rows.map((r) => r.amountDelta)).toEqual([45000]);
    });

    it("refuses to delete a payment in a closed month", async () => {
      const party = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });
      const old = await recordPartyPayment(
        db,
        { businessId },
        { partyId: party.id, accountId, direction: "out", amount: 5, date: Date.now() - 5 * 86_400_000 },
      );
      await updateBooksSettings(db, businessId, { accountantTools: false, closedThrough: Date.now() - 2 * 86_400_000 });
      await expect(deletePartyPayment(db, { businessId }, old.id, { reason: "mistake" })).rejects.toThrow(
        /so this entry can't be deleted/,
      );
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
