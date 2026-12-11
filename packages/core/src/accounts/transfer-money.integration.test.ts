import { describe, it, expect, beforeEach } from "vitest";
import { businesses, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { getAccountBalance } from "./get-account-balance";
import { createAccount } from "./create-account";
import { transferMoney } from "./transfer-money";
import { insertRow } from "../lib/db";

describe("transferMoney (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let cashId: string;
  let bankId: string;
  const now = Date.now();

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
    cashId = (await createAccount(db, { businessId }, { name: "Cash In Hand", type: "cash", openingBalance: 5000 })).id;
    bankId = (await createAccount(db, { businessId }, { name: "Meezan Bank", type: "bank", openingBalance: 0 })).id;
  });
  const balance = (accountId: string) => getAccountBalance(db, { businessId, accountId });

  it("moves money out of one account into the other, as one linked pair", async () => {
    const t = await transferMoney(
      db,
      { businessId },
      { fromAccountId: cashId, toAccountId: bankId, amount: 3000, note: "Evening deposit", date: now },
    );
    expect(await balance(cashId)).toBe(200000);
    expect(await balance(bankId)).toBe(300000);
    expect(t.outEntry).toMatchObject({
      refType: "transfer",
      refId: t.transferId,
      amountDelta: -300000,
      reason: "Moved to Meezan Bank (Evening deposit)",
      createdAt: now,
    });
    expect(t.inEntry).toMatchObject({
      refType: "transfer",
      refId: t.transferId,
      amountDelta: 300000,
      reason: "Moved from Cash In Hand (Evening deposit)",
    });
  });

  it("refuses the same account, a zero amount, and another shop's account, and writes nothing", async () => {
    const otherShop = (await insertRow(db, businesses, { name: "Other", businessType: "general_store" }))!.id;
    const theirBank = (await insertRow(db, accounts, { businessId: otherShop, name: "Their bank", type: "bank" }))!.id;
    const move = (fromAccountId: string, toAccountId: string, amount = 100) =>
      transferMoney(db, { businessId }, { fromAccountId, toAccountId, amount, date: now });

    await expect(move(cashId, cashId)).rejects.toThrow("two different accounts");
    await expect(move(cashId, bankId, 0)).rejects.toThrow("greater than 0");
    await expect(move(cashId, theirBank)).rejects.toThrow("account doesn't exist");
    expect(await balance(cashId)).toBe(500000);
    expect(await getAccountBalance(db, { businessId: otherShop, accountId: theirBank })).toBe(0);
  });

  it("may take an account below zero (offline tills); the screen warns", async () => {
    await transferMoney(db, { businessId }, { fromAccountId: bankId, toAccountId: cashId, amount: 100, date: now });
    expect(await balance(bankId)).toBe(-10000);
  });
});
