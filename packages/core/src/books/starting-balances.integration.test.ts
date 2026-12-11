import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, warehouses, accounts, ledgerEvents, loans } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { booked, forgetBooks } from "../test-utils/books";
import { insertRow } from "../lib/db";
import { createParty } from "../ledger/create-party";
import { createItem } from "../inventory/create-item";
import { recordMoney, listLoans } from "../accounts/money-entries";
import { getAccountBalance } from "../accounts/get-account-balance";
import { getStartingBalances, saveStartingBalances } from "./starting-balances";
import { checkBooks, postHistoryToBooks } from "./post-history";
import { getTrialBalance } from "./trial-balance";

describe("starting balances (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  const asOf = Date.UTC(2026, 6, 1);

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" })).id;
  });

  const save = (input: Partial<Parameters<typeof saveStartingBalances>[2]>) =>
    saveStartingBalances(db, { businessId }, { asOf, accounts: [], parties: [], loans: [], ...input });
  const balances = async () => Object.fromEntries((await getTrialBalance(db, businessId)).map((r) => [r.name, r.balance]));

  it("before anything is saved: the setup day, every account and party at what was entered, stock read from items", async () => {
    const ali = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 500 });
    await createItem(db, { businessId, warehouseId }, { name: "Soap", salePrice: 150, purchasePrice: 100, openingStock: 10 });
    const start = await getStartingBalances(db, businessId);
    expect(start).toMatchObject({
      isSet: false,
      accounts: [{ id: cashId, name: "Cash In Hand", type: "cash", amount: 0 }],
      parties: [{ id: ali.id, amount: 50000 }],
      loans: [],
      stockValue: 100000,
    });
  });

  it("saves cash, khata both ways and a running loan, dated the as-of day, all against the owner's starting money", async () => {
    const ali = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });
    const dist = await createParty(db, { businessId }, { name: "Distributor", type: "supplier", openingBalance: 0 });
    const result = await save({
      accounts: [{ accountId: cashId, amount: 25000 }],
      parties: [
        { partyId: ali.id, amount: 1200 },
        { partyId: dist.id, amount: -8000 },
      ],
      loans: [{ lender: "Meezan Bank", amount: 50000 }],
    });
    expect(result).toEqual({ changed: 4 });
    expect(await balances()).toEqual({
      "Cash In Hand": 2500000,
      "Customers owe you": 120000,
      "You owe suppliers": -800000,
      "Loan from Meezan Bank": -5000000,
      "Owner's starting money": 3180000,
    });
    expect((await booked(db, "opening_balance", ali.id)).dates).toEqual([asOf]);
    expect(await getAccountBalance(db, { businessId, accountId: cashId })).toBe(2500000);
    expect(await listLoans(db, businessId)).toMatchObject([{ lender: "Meezan Bank", owed: 5000000, startingOwed: 5000000 }]);
    const start = await getStartingBalances(db, businessId);
    expect(start).toMatchObject({ asOf, isSet: true, accounts: [{ amount: 2500000 }] });
    expect(await checkBooks(db, businessId)).toEqual([]);
  });

  it("changing a balance adds only the difference; nothing is overwritten; unchanged ones write nothing", async () => {
    const ali = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 500 });
    expect(await save({ parties: [{ partyId: ali.id, amount: 800 }], accounts: [{ accountId: cashId, amount: 0 }] })).toEqual({ changed: 1 });
    const rows = await db.select().from(ledgerEvents).where(eq(ledgerEvents.partyId, ali.id));
    expect(rows.map((r) => r.amountDelta).sort()).toEqual([30000, 50000]);
    expect(await save({ parties: [{ partyId: ali.id, amount: 800 }] })).toEqual({ changed: 0 });
    expect((await getStartingBalances(db, businessId)).parties[0]!.amount).toBe(80000);
    expect((await balances())["Customers owe you"]).toBe(80000);
  });

  it("a starting loan can be lowered, but not below what was already repaid", async () => {
    await save({ loans: [{ lender: "Uncle", amount: 1000 }] });
    const [loan] = await db.select().from(loans);
    await recordMoney(db, { businessId }, { accountId: cashId, kind: "loan_repaid", loanId: loan!.id, amount: 600, date: asOf + 1 });
    await expect(save({ loans: [{ loanId: loan!.id, amount: 500 }] })).rejects.toThrow(
      /More than that was already repaid to Uncle\. The starting amount must be at least Rs 600\.00/,
    );
    await save({ loans: [{ loanId: loan!.id, amount: 700 }] });
    expect((await listLoans(db, businessId))[0]!.owed).toBe(10000);
  });

  it("refuses a future date, a lender already listed, a loan below zero and records from another shop", async () => {
    await expect(save({ asOf: Date.now() + 86400000 })).rejects.toThrow(/can't be in the future/);
    await save({ loans: [{ lender: "Uncle", amount: 100 }] });
    await expect(save({ loans: [{ lender: "uncle", amount: 5 }] })).rejects.toThrow(/uncle is already in the loans list/);
    await expect(save({ loans: [{ lender: "Bank", amount: -1 }] })).rejects.toThrow(/can't be below zero/);
    await expect(save({ loans: [{ amount: 1 }] })).rejects.toThrow(/Who lent the money/);
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "general_store" })).id;
    const theirCash = (await insertRow(db, accounts, { businessId: other, name: "Cash", type: "cash" })).id;
    await expect(save({ accounts: [{ accountId: theirCash, amount: 5 }] })).rejects.toThrow(/account doesn't exist/);
    // A new lender left at zero is not created.
    await save({ loans: [{ lender: "Nobody", amount: 0 }] });
    expect(await db.select().from(loans)).toHaveLength(1);
  });

  it("history rebuilds the same books, including a running loan that has no ledger rows; running it again adds nothing", async () => {
    const ali = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });
    await save({
      accounts: [{ accountId: cashId, amount: 900 }],
      parties: [{ partyId: ali.id, amount: 300 }],
      loans: [{ lender: "Uncle", amount: 400 }],
    });
    await save({ loans: [{ loanId: (await db.select().from(loans))[0]!.id, amount: 450 }] });
    const live = await balances();
    await forgetBooks(db);
    expect((await postHistoryToBooks(db, businessId)).leftover).toEqual([]);
    expect(await balances()).toEqual(live);
    expect((await postHistoryToBooks(db, businessId)).entries).toBe(0);
  });
});
