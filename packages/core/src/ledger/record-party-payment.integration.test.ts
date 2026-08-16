import { describe, it, expect, beforeEach } from "vitest";
import { businesses, accounts, ledgerEvents } from "@business-suite/db/schema";
import { eq } from "drizzle-orm";
import { createTestDb } from "../test-utils/create-test-db";
import { createParty } from "./create-party";
import { recordPartyPayment, editPartyPayment, deletePartyPayment } from "./record-party-payment";
import { getPartyBalance } from "./get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";

describe("recordPartyPayment (integration)", () => {
  let db: ReturnType<typeof createTestDb>;
  let businessId: string;
  let accountId: string;

  beforeEach(async () => {
    db = createTestDb();
    const [business] = await db.insert(businesses).values({ name: "Test Shop", businessType: "retail" }).returning();
    businessId = business!.id;
    const [account] = await db.insert(accounts).values({ businessId, name: "Cash In Hand", type: "cash" }).returning();
    accountId = account!.id;
  });

  it("'in' (You Got) reduces the party's balance and increases the account's", async () => {
    const party = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 1000 });
    expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(100000);

    recordPartyPayment(db, { businessId }, {
      partyId: party.id,
      accountId,
      direction: "in",
      amount: 300,
      date: Date.now(),
    });

    expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(70000);
    expect(await getAccountBalance(db, { businessId, accountId })).toBe(30000);
  });

  it("'out' (You Gave) increases the party's balance and decreases the account's", async () => {
    const party = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });

    recordPartyPayment(db, { businessId }, {
      partyId: party.id,
      accountId,
      direction: "out",
      amount: 500,
      date: Date.now(),
    });

    expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(50000);
    expect(await getAccountBalance(db, { businessId, accountId })).toBe(-50000);
  });

  it("rejects a non-positive amount", () => {
    expect(() =>
      recordPartyPayment(db, { businessId }, {
        partyId: "whatever",
        accountId,
        direction: "in",
        amount: 0,
        date: Date.now(),
      }),
    ).toThrow();
  });

  describe("editPartyPayment", () => {
    it("reverses the original entry and posts a fresh corrected one, never mutating the original row", async () => {
      const party = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });
      const original = recordPartyPayment(db, { businessId }, {
        partyId: party.id,
        accountId,
        direction: "in",
        amount: 300,
        date: Date.now(),
      });
      expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(-30000);

      editPartyPayment(db, { businessId }, {
        entryId: original.id,
        partyId: party.id,
        accountId,
        direction: "in",
        amount: 500,
        date: Date.now(),
      });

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
      const [saleEvent] = await db
        .insert(ledgerEvents)
        .values({ businessId, partyId: party.id, amountDelta: 10000, refType: "sale", refId: "sale-1" })
        .returning();

      expect(() =>
        editPartyPayment(db, { businessId }, {
          entryId: saleEvent!.id,
          partyId: party.id,
          accountId,
          direction: "in",
          amount: 100,
          date: Date.now(),
        }),
      ).toThrow();
    });
  });

  describe("deletePartyPayment", () => {
    it("nets the party and account balance back to zero via a reversal, without deleting the row", async () => {
      const party = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });
      const entry = recordPartyPayment(db, { businessId }, {
        partyId: party.id,
        accountId,
        direction: "out",
        amount: 400,
        date: Date.now(),
      });
      expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(40000);

      deletePartyPayment(db, { businessId }, entry.id);

      expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(0);
      expect(await getAccountBalance(db, { businessId, accountId })).toBe(0);
      const allEvents = await db.select().from(ledgerEvents).where(eq(ledgerEvents.partyId, party.id));
      expect(allEvents).toHaveLength(2);
    });

    it("refuses to reverse the same entry twice — a real bug this test exists specifically to catch", async () => {
      const party = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });
      const entry = recordPartyPayment(db, { businessId }, {
        partyId: party.id,
        accountId,
        direction: "out",
        amount: 400,
        date: Date.now(),
      });

      deletePartyPayment(db, { businessId }, entry.id);
      expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(0);

      // Deleting again must not silently un-reverse the first correction.
      expect(() => deletePartyPayment(db, { businessId }, entry.id)).toThrow();
      expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(0);
    });
  });
});
