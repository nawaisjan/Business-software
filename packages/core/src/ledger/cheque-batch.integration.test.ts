import { describe, it, expect, beforeEach } from "vitest";
import { businesses, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createParty } from "./create-party";
import { recordCheque, clearCheques, bounceCheques, listCheques } from "./cheques";
import { getPartyBalance } from "./get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";

const DAY = 86_400_000;

/** Cheques → select → Mark cleared / Mark bounced (plan step 6). */
describe("cheques in bulk (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let bankId: string;
  let partyId: string;
  const ctx = () => ({ businessId });
  const cheque = (number: string, amount: number, chequeDate = Date.now() - DAY) =>
    recordCheque(db, ctx(), { partyId, direction: "in", number, bank: "HBL", amount, chequeDate });

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" }))!.id;
    bankId = (await insertRow(db, accounts, { businessId, name: "Meezan Bank", type: "bank" }))!.id;
    partyId = (await createParty(db, ctx(), { name: "Ali", type: "customer", openingBalance: 10_000 })).id;
  });

  it("clears many into one account, skipping the ones that can't clear, with the reason", async () => {
    const a = await cheque("001", 1_000);
    const b = await cheque("002", 2_000);
    const later = await cheque("003", 3_000, Date.now() + 5 * DAY);
    const result = await clearCheques(db, ctx(), { chequeIds: [a.id, b.id, later.id], accountId: bankId, date: Date.now() });
    expect(result.done.map((c) => c.number).sort()).toEqual(["001", "002"]);
    expect(result.skipped).toEqual([{ id: later.id, number: "003", reason: expect.stringContaining("dated") }]);
    expect(await getAccountBalance(db, { businessId, accountId: bankId })).toBe(300_000);
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(700_000);
    // The skipped one is untouched; doing it again skips the cleared ones as "already cleared".
    const again = await clearCheques(db, ctx(), { chequeIds: [a.id], accountId: bankId, date: Date.now() });
    expect(again).toEqual({ done: [], skipped: [{ id: a.id, number: "001", reason: "This cheque is already cleared." }] });
    expect((await listCheques(db, businessId)).find((c) => c.id === later.id)?.status).toBe("pending");
  });

  it("bounces many with one reason, undoing the ones that had cleared", async () => {
    const a = await cheque("001", 1_000);
    const b = await cheque("002", 2_000);
    await clearCheques(db, ctx(), { chequeIds: [a.id], accountId: bankId, date: Date.now() });
    const result = await bounceCheques(db, ctx(), { chequeIds: [a.id, b.id], reason: "Account closed", date: Date.now() });
    expect(result.skipped).toEqual([]);
    expect(result.done.map((c) => [c.number, c.status, c.bounceReason]).sort()).toEqual([
      ["001", "bounced", "Account closed"],
      ["002", "bounced", "Account closed"],
    ]);
    expect(await getAccountBalance(db, { businessId, accountId: bankId })).toBe(0);
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(1_000_000);
  });

  it("ignores another business's cheques", async () => {
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "retail" }))!.id;
    const mine = await cheque("001", 1_000);
    const result = await clearCheques(db, { businessId: other }, { chequeIds: [mine.id], accountId: bankId, date: Date.now() });
    expect(result).toEqual({ done: [], skipped: [] });
  });
});
