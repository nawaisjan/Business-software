import { describe, it, expect, beforeEach } from "vitest";
import { businesses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { getPartyBalance } from "./get-party-balance";
import { createParty } from "./create-party";
import { recordLedgerEvent } from "./record-ledger-event";

describe("party balance (integration)", () => {
  let db: ReturnType<typeof createTestDb>;
  let businessId: string;

  beforeEach(async () => {
    db = createTestDb();
    const [business] = await db
      .insert(businesses)
      .values({ name: "Test Shop", businessType: "retail" })
      .returning();
    businessId = business!.id;
  });

  it("seeds the balance from opening balance as a ledger event, not a stored column", async () => {
    const party = await createParty(
      db,
      { businessId },
      { name: "Ali", type: "customer", openingBalance: 500 },
    );

    expect(party.openingBalance).toBe(50000); // stored in paisa, for audit/display only
    expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(50000);
  });

  it("a zero opening balance records no event and the party starts at zero", async () => {
    const party = await createParty(db, { businessId }, { name: "Ahmad", type: "customer", openingBalance: 0 });
    expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(0);
  });

  it("balance goes up on a sale and down on a payment received", async () => {
    const party = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });

    await recordLedgerEvent(db, { businessId, partyId: party.id, amountDelta: 100000, refType: "sale", refId: "sale-1" });
    expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(100000);

    await recordLedgerEvent(db, { businessId, partyId: party.id, amountDelta: -40000, refType: "payment", refId: "sale-1" });
    expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(60000);
  });

  it("a negative balance means the business owes the party (supplier overpayment, etc.)", async () => {
    const party = await createParty(db, { businessId }, { name: "Supplier Co", type: "supplier", openingBalance: 0 });
    await recordLedgerEvent(db, { businessId, partyId: party.id, amountDelta: -20000, refType: "payment", refId: "payment-1" });
    expect(await getPartyBalance(db, { businessId, partyId: party.id })).toBe(-20000);
  });
});
