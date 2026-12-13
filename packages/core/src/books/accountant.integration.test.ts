import { describe, it, expect, beforeEach } from "vitest";
import { eq, sql } from "drizzle-orm";
import { businesses, warehouses, accounts, sales, stockLedger, journalEntries, ledgerAccounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { busyDay } from "../test-utils/busy-day";
import { insertRow } from "../lib/db";
import { createItem } from "../inventory/create-item";
import { createSale } from "../invoice/create-sale";
import { voidSale } from "../invoice/void-sale";
import { createExpense } from "../expenses/expenses";
import { createParty } from "../ledger/create-party";
import { ledgerAccountFor } from "./chart";
import { getTrialBalance } from "./trial-balance";
import { checkBooks } from "./post-history";
import { postJournal } from "./post-journal";
import { updateBooksSettings } from "./month-lock";
import { getVoidsAndReturns } from "./more-reports";
import {
  archiveLedgerAccount,
  createManualJournal,
  getGeneralLedger,
  getJournal,
  listChartOfAccounts,
  restoreLedgerAccount,
  saveLedgerAccount,
  voidManualJournal,
} from "./accountant";

const DAY = 86_400_000;
const now = Date.now();
const yesterday = now - DAY;
const all = { start: 0, end: now + 60_000 };

describe("month lock and accountant tools (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let soapId: string;
  let cashId: string;
  const count = async (table: typeof sales | typeof stockLedger) =>
    Number(
      (
        await db
          .select({ n: sql<number>`COUNT(*)` })
          .from(table)
          .where(eq(table.businessId, businessId))
      )[0]!.n,
    );

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" })).id;
    soapId = (
      await createItem(db, { businessId, warehouseId }, { name: "Soap", salePrice: 150, purchasePrice: 100, openingStock: 20 })
    ).id;
  });

  describe("month lock", () => {
    const sell = (date: number) =>
      createSale(
        db,
        { businessId, warehouseId, amountReceived: 150, receivingAccountId: cashId },
        { partyId: null, date, channel: "pos", items: [{ itemId: soapId, qty: 1, unitPrice: 150 }] },
      );

    it("only a day that is over can be closed", async () => {
      await expect(updateBooksSettings(db, businessId, { accountantTools: false, closedThrough: now + DAY })).rejects.toThrow(
        /days that are over/,
      );
      const profile = await updateBooksSettings(db, businessId, { accountantTools: false, closedThrough: yesterday });
      expect(profile).toMatchObject({ booksClosedThrough: yesterday, accountantTools: false });
      expect(profile.booksClosedAt).toBeGreaterThanOrEqual(now);
    });

    it("refuses anything dated in a closed month and saves none of it; today's bills can still be deleted", async () => {
      const old = await sell(now - 30 * DAY);
      await updateBooksSettings(db, businessId, { accountantTools: false, closedThrough: yesterday });
      const [salesBefore, stockBefore] = [await count(sales), await count(stockLedger)];

      await expect(sell(now - 2 * DAY)).rejects.toThrow(/books are closed up to/);
      await expect(
        createExpense(db, { businessId }, { category: "Rent", amount: 500, accountId: cashId, date: now - 3 * DAY }),
      ).rejects.toThrow(/closed/);
      expect([await count(sales), await count(stockLedger)]).toEqual([salesBefore, stockBefore]);

      const today = await sell(now); // today is open
      // A closed month's bills can't be deleted either: its sales list would change (QuickBooks, Xero).
      await expect(voidSale(db, { businessId }, old.id)).rejects.toThrow(
        /books are closed up to .*, so this bill can't be deleted or changed/,
      );
      expect((await db.select().from(sales).where(eq(sales.id, old.id)))[0]!.voidedAt).toBeNull();
      await voidSale(db, { businessId }, today.id); // the undo is dated today
      const undo = (await db.select().from(journalEntries).where(eq(journalEntries.businessId, businessId))).find(
        (e) => e.reversesId,
      );
      expect(undo!.date).toBeGreaterThan(yesterday);
    });

    it("reopening needs a reason; clearing the lock opens everything again", async () => {
      await updateBooksSettings(db, businessId, { accountantTools: false, closedThrough: yesterday });
      await expect(
        updateBooksSettings(db, businessId, { accountantTools: false, closedThrough: yesterday - 10 * DAY }),
      ).rejects.toThrow(/why/);
      await expect(updateBooksSettings(db, businessId, { accountantTools: false, closedThrough: null })).rejects.toThrow(/why/);
      const open = await updateBooksSettings(db, businessId, {
        accountantTools: false,
        closedThrough: null,
        reason: "Missed a bill",
      });
      expect(open).toMatchObject({ booksClosedThrough: null, booksClosedAt: null });
      await sell(now - 2 * DAY);
      // Switching the tools on leaves the lock as it is (no reason needed).
      await updateBooksSettings(db, businessId, { accountantTools: false, closedThrough: yesterday });
      expect(await updateBooksSettings(db, businessId, { accountantTools: true, closedThrough: yesterday })).toMatchObject({
        accountantTools: true,
      });
    });

    it("lists entries that reached a closed month after closing (a till that was offline)", async () => {
      await updateBooksSettings(db, businessId, { accountantTools: false, closedThrough: yesterday });
      expect((await getJournal(db, businessId, { afterClosing: true })).entries).toEqual([]);
      // Synced in from another till: written straight into the books, as sync does.
      const late = await insertRow(db, journalEntries, {
        businessId,
        date: now - 5 * DAY,
        refType: "expense",
        createdAt: Date.now() + 1000,
      });
      expect((await getJournal(db, businessId, { afterClosing: true })).entries.map((e) => e.entryId)).toEqual([late.id]);
    });

    it("history posting is never blocked (it rebuilds what already happened)", async () => {
      await updateBooksSettings(db, businessId, { accountantTools: false, closedThrough: yesterday });
      const entry = await postJournal(db, {
        businessId,
        date: now - 10 * DAY,
        refType: "expense",
        refId: "x",
        history: true,
        lines: [
          { account: { expenseCategory: "Rent" }, amount: 100 },
          { account: "owner_capital", amount: -100 },
        ],
      });
      expect(entry).not.toBeNull();
    });
  });

  describe("manual entries and own accounts", () => {
    const on = () => updateBooksSettings(db, businessId, { accountantTools: true, closedThrough: null });

    it("are refused while the accountant tools are off", async () => {
      const furniture = await saveLedgerAccount(db, businessId, { name: "Shop furniture", type: "asset" });
      const capital = await ledgerAccountFor(db, businessId, "owner_capital");
      const input = {
        date: now,
        note: "Furniture brought from home",
        lines: [
          { ledgerAccountId: furniture.id, debit: 5000, credit: 0 },
          { ledgerAccountId: capital, debit: 0, credit: 5000 },
        ],
      };
      await expect(createManualJournal(db, { businessId }, input)).rejects.toThrow(/Accountant tools are off/);
      await on();
      const jv = await createManualJournal(db, { businessId }, input);
      expect(jv.number).toMatch(/^JV-/);
      expect((await getTrialBalance(db, businessId)).reduce((s, r) => s + r.balance, 0)).toBe(0);
      expect(await checkBooks(db, businessId)).toEqual([]);
    });

    it("never touch accounts kept by documents (cash, khata, stock), and must balance", async () => {
      await on();
      const capital = await ledgerAccountFor(db, businessId, "owner_capital");
      const rent = await ledgerAccountFor(db, businessId, { expenseCategory: "Rent" });
      const kept = await Promise.all(
        (["inventory", "receivable", "payable", "customer_credit"] as const).map((r) => ledgerAccountFor(db, businessId, r)),
      );
      kept.push(await ledgerAccountFor(db, businessId, { cashBankAccountId: cashId }));
      for (const id of kept) {
        await expect(
          createManualJournal(
            db,
            { businessId },
            {
              date: now,
              note: "x",
              lines: [
                { ledgerAccountId: id, debit: 100, credit: 0 },
                { ledgerAccountId: capital, debit: 0, credit: 100 },
              ],
            },
          ),
        ).rejects.toThrow(/only through its own documents/);
      }
      const line = (ledgerAccountId: string, debit: number, credit: number) => ({ ledgerAccountId, debit, credit });
      await expect(
        createManualJournal(db, { businessId }, { date: now, note: "x", lines: [line(rent, 100, 0), line(capital, 0, 90)] }),
      ).rejects.toThrow(/add up to the same/);
      await expect(
        createManualJournal(db, { businessId }, { date: now, note: "x", lines: [line(rent, 100, 100), line(capital, 0, 0)] }),
      ).rejects.toThrow(/debit or a credit/);
      await expect(
        createManualJournal(db, { businessId }, { date: now, note: "x", lines: [line(rent, 100, 0)] }),
      ).rejects.toThrow(/two lines/);
      // A closed month refuses manual entries too.
      await updateBooksSettings(db, businessId, { accountantTools: true, closedThrough: yesterday });
      await expect(
        createManualJournal(
          db,
          { businessId },
          { date: now - 2 * DAY, note: "x", lines: [line(rent, 100, 0), line(capital, 0, 100)] },
        ),
      ).rejects.toThrow(/closed/);
      expect(await db.select().from(journalEntries).where(eq(journalEntries.refType, "manual_journal"))).toEqual([]);
    });

    it("undo posts the mirror today, once; the journal shows both and offers undo only before", async () => {
      await on();
      const capital = await ledgerAccountFor(db, businessId, "owner_capital");
      const rent = await ledgerAccountFor(db, businessId, { expenseCategory: "Rent" });
      const jv = await createManualJournal(
        db,
        { businessId },
        {
          date: now - 2 * DAY,
          note: "Rent paid from home",
          lines: [
            { ledgerAccountId: rent, debit: 2500.5, credit: 0 },
            { ledgerAccountId: capital, debit: 0, credit: 2500.5 },
          ],
        },
      );
      let journal = await getJournal(db, businessId, all);
      const entry = journal.entries.find((e) => e.refType === "manual_journal")!;
      expect(entry).toMatchObject({ number: jv.number, memo: "Rent paid from home", canUndo: true, reversal: false });
      expect(entry.lines.map((l) => l.amount)).toEqual([250050, -250050]);

      await expect(voidManualJournal(db, { businessId }, { id: jv.id, reason: "" })).rejects.toThrow(/why/);
      const undone = await voidManualJournal(db, { businessId }, { id: jv.id, reason: "Entered twice" });
      expect(undone).toMatchObject({ voidReason: "Entered twice" });
      expect((await getVoidsAndReturns(db, businessId, all)).map((r) => [r.kind, r.number, r.why])).toEqual([
        ["journal", jv.number, { reason: "other", note: "Entered twice" }],
      ]);
      await expect(voidManualJournal(db, { businessId }, { id: jv.id, reason: "Again" })).rejects.toThrow(/already undone/);

      journal = await getJournal(db, businessId, all);
      const manual = journal.entries.filter((e) => e.refType === "manual_journal");
      expect(manual.map((e) => [e.reversal, e.canUndo, e.number])).toEqual([
        [true, false, jv.number],
        [false, false, jv.number],
      ]);
      expect(manual[0]!.date).toBeGreaterThan(yesterday);
      expect((await getTrialBalance(db, businessId)).find((r) => r.ledgerAccountId === rent)).toBeUndefined();
    });

    it("own accounts: unique names, type fixed once used, archive only at zero; the app's accounts stay as they are", async () => {
      await on();
      const deposit = await saveLedgerAccount(db, businessId, { name: "Rent deposit", type: "asset" });
      await expect(saveLedgerAccount(db, businessId, { name: "rent DEPOSIT", type: "asset" })).rejects.toThrow(
        /already an account/,
      );
      expect(
        await saveLedgerAccount(db, businessId, { id: deposit.id, name: "Shop rent deposit", type: "expense" }),
      ).toMatchObject({ type: "expense" });
      await saveLedgerAccount(db, businessId, { id: deposit.id, name: "Shop rent deposit", type: "asset" });

      const capital = await ledgerAccountFor(db, businessId, "owner_capital");
      await expect(saveLedgerAccount(db, businessId, { id: capital, name: "Mine", type: "equity" })).rejects.toThrow(/app's own/);
      await expect(archiveLedgerAccount(db, businessId, capital)).rejects.toThrow(/app's own/);

      const line = (ledgerAccountId: string, debit: number, credit: number) => ({ ledgerAccountId, debit, credit });
      await createManualJournal(
        db,
        { businessId },
        { date: now, note: "Deposit", lines: [line(deposit.id, 10000, 0), line(capital, 0, 10000)] },
      );
      await expect(
        saveLedgerAccount(db, businessId, { id: deposit.id, name: "Shop rent deposit", type: "expense" }),
      ).rejects.toThrow(/type can't change/);
      await expect(archiveLedgerAccount(db, businessId, deposit.id)).rejects.toThrow(/zero/);
      await createManualJournal(
        db,
        { businessId },
        { date: now, note: "Deposit back", lines: [line(capital, 10000, 0), line(deposit.id, 0, 10000)] },
      );
      await archiveLedgerAccount(db, businessId, deposit.id);
      await expect(
        createManualJournal(db, { businessId }, { date: now, note: "x", lines: [line(deposit.id, 1, 0), line(capital, 0, 1)] }),
      ).rejects.toThrow(/archived/);

      const chart = await listChartOfAccounts(db, businessId);
      expect(chart.find((a) => a.id === deposit.id)).toMatchObject({
        own: true,
        archived: true,
        manual: false,
        used: true,
        balance: 0,
      });
      expect(chart.find((a) => a.role === "inventory")).toMatchObject({ own: false, manual: false });
      expect(await db.select().from(ledgerAccounts).where(eq(ledgerAccounts.id, capital))).toEqual([
        expect.objectContaining({ name: "Owner's money in" }),
      ]);

      // Restore: takes entries again; the app's own and one in use are refused; the name stayed taken meanwhile.
      await expect(saveLedgerAccount(db, businessId, { name: "Shop rent deposit", type: "asset" })).rejects.toThrow(
        /already an account/,
      );
      await expect(restoreLedgerAccount(db, businessId, capital)).rejects.toThrow(/app's own/);
      await restoreLedgerAccount(db, businessId, deposit.id);
      expect((await listChartOfAccounts(db, businessId)).find((a) => a.id === deposit.id)).toMatchObject({ archived: false });
      await expect(restoreLedgerAccount(db, businessId, deposit.id)).rejects.toThrow(/already in use/);
      await createManualJournal(
        db,
        { businessId },
        { date: now, note: "y", lines: [line(deposit.id, 1, 0), line(capital, 0, 1)] },
      );
    });
  });

  it("the general ledger: start + lines = end for every account, and the ends match the trial balance (busy day)", async () => {
    const { db, businessId } = await busyDay();
    const tb = await getTrialBalance(db, businessId);
    const midway = { start: now - 2 * DAY, end: now + 60_000 };
    for (const row of tb) {
      const ledger = await getGeneralLedger(db, businessId, { ledgerAccountId: row.ledgerAccountId, ...midway });
      expect(ledger.closing).toBe(row.balance);
      expect(ledger.opening + ledger.lines.reduce((s, l) => s + l.amount, 0)).toBe(ledger.closing);
      expect(ledger.lines.at(-1)?.balance ?? ledger.opening).toBe(ledger.closing);
    }
    await expect(
      getGeneralLedger(db, businessId, { ledgerAccountId: tb[0]!.ledgerAccountId, start: 5, end: 1 }),
    ).rejects.toThrow();
  });

  it("a customer's party name shows on the ledger lines", async () => {
    const ali = await createParty(db, { businessId }, { name: "Ali", type: "customer", openingBalance: 0 });
    await createSale(
      db,
      { businessId, warehouseId },
      { partyId: ali.id, date: now, channel: "invoice", items: [{ itemId: soapId, qty: 1, unitPrice: 150 }] },
    );
    const receivable = await ledgerAccountFor(db, businessId, "receivable");
    const ledger = await getGeneralLedger(db, businessId, { ledgerAccountId: receivable, ...all });
    expect(ledger.lines).toEqual([expect.objectContaining({ refType: "sale", partyName: "Ali", amount: 15000, balance: 15000 })]);
  });
});
