import { describe, it, expect, beforeEach } from "vitest";
import { businesses, accounts, ledgerEvents, accountLedger } from "@business-suite/db/schema";
import { and, eq } from "drizzle-orm";
import { createTestDb } from "../test-utils/create-test-db";
import { createParty } from "./create-party";
import { updateParty } from "./update-party";
import { listPartyAreas } from "./party-areas";
import { recordPartyPayment, editPartyPayment, deletePartyPayment } from "./record-party-payment";
import { recordCheque, clearCheque, bounceCheque, redepositCheque, cancelCheque, listCheques } from "./cheques";
import { markPartyReminded } from "./mark-party-reminded";
import { getPartyBalance } from "./get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";
import { getPartyStatement } from "../reports/get-party-statement";
import { getReceivablesAgeing } from "../reports/get-receivables-ageing";
import { importParties } from "../import/import-parties";
import { listPartiesWithBalance } from "./list-parties-with-balance";
import { insertRow } from "../lib/db";

const DAY = 86_400_000;

/** Task 6c (plans/research/khata.md): both-sided parties, areas, settlement discounts, cheques, reminders. */
describe("khata improvements (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let bankId: string;
  const ctx = () => ({ businessId });
  const balance = (partyId: string) => getPartyBalance(db, { businessId, partyId });

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" }))!.id;
    bankId = (await insertRow(db, accounts, { businessId, name: "Meezan Bank", type: "bank" }))!.id;
  });

  describe("a party that is both customer and supplier", () => {
    it("keeps one balance, and changing the type never touches it", async () => {
      const party = await createParty(db, ctx(), { name: "Bilal Traders", type: "both", openingBalance: 500 });
      expect(party.type).toBe("both");
      // They sold to us (we pay out) and bought from us: one net khata.
      await recordPartyPayment(db, ctx(), {
        partyId: party.id,
        accountId: bankId,
        direction: "in",
        amount: 800,
        date: Date.now(),
      });
      expect(await balance(party.id)).toBe(-30000);

      const { after } = await updateParty(db, businessId, { partyId: party.id, name: "Bilal Traders", type: "supplier" });
      expect(after.type).toBe("supplier");
      expect(await balance(party.id)).toBe(-30000);
    });

    it("keeps the type and reminder choice when an edit leaves them out", async () => {
      const party = await createParty(db, ctx(), { name: "Ali", type: "both", openingBalance: 0, remindersOff: true });
      const { after } = await updateParty(db, businessId, { partyId: party.id, name: "Ali Khan" });
      expect(after).toMatchObject({ type: "both", remindersOff: true });
    });

    it("imports 'Both' (and 'customer/supplier', 'dono') as both", async () => {
      const result = await importParties(
        db,
        businessId,
        [
          { name: "A", type: "Both" },
          { name: "B", type: "Customer / Supplier" },
          { name: "C", type: "dono" },
          { name: "D", type: "maybe" },
        ],
        { duplicates: "skip", defaultType: "customer" },
      );
      expect(result.created).toBe(3);
      expect(result.errors[0]?.message).toBe("Type must be Customer, Supplier or Both");
      const list = await listPartiesWithBalance(db, { businessId });
      expect(list.map((p) => p.type)).toEqual(["both", "both", "both"]);
    });
  });

  describe("areas", () => {
    it("reuses the spelling already in use, whatever the case or spacing, and lists each area once", async () => {
      const a = await createParty(db, ctx(), { name: "A", type: "customer", openingBalance: 0, area: "Saddar" });
      const b = await createParty(db, ctx(), { name: "B", type: "customer", openingBalance: 0, area: "  saddar " });
      const c = await createParty(db, ctx(), { name: "C", type: "customer", openingBalance: 0, area: "Route   3" });
      await createParty(db, ctx(), { name: "D", type: "customer", openingBalance: 0, area: "  " });
      expect([a.area, b.area, c.area]).toEqual(["Saddar", "Saddar", "Route 3"]);
      expect(await listPartyAreas(db, businessId)).toEqual(["Route 3", "Saddar"]);

      // Clearing the area on edit removes it; history isn't tied to an area.
      const { after } = await updateParty(db, businessId, { partyId: c.id, name: "C", area: "" });
      expect(after.area).toBeNull();
      expect(await listPartyAreas(db, businessId)).toEqual(["Saddar"]);
    });

    it("an import fills in the area, matched to the existing spelling", async () => {
      await createParty(db, ctx(), { name: "A", type: "customer", openingBalance: 0, area: "Saddar" });
      await importParties(
        db,
        businessId,
        [
          { name: "B", area: "SADDAR" },
          { name: "C", area: "Gulberg" },
        ],
        { duplicates: "skip", defaultType: "customer" },
      );
      expect(await listPartyAreas(db, businessId)).toEqual(["Gulberg", "Saddar"]);
    });

    it("the ageing report carries each customer's area and address, for collection lists", async () => {
      await createParty(db, ctx(), { name: "A", type: "customer", openingBalance: 100, area: "Saddar", address: "Shop 4" });
      await createParty(db, ctx(), { name: "B", type: "customer", openingBalance: 200 });
      const { rows } = await getReceivablesAgeing(db, businessId);
      expect(rows.map((r) => [r.name, r.area, r.address])).toEqual([
        ["B", null, null],
        ["A", "Saddar", "Shop 4"],
      ]);
    });
  });

  describe("settlement discount", () => {
    it("You Got Rs 9,800 + Rs 200 discount clears Rs 10,000; the discount never touches the bank", async () => {
      const party = await createParty(db, ctx(), { name: "Ali", type: "customer", openingBalance: 10_000 });
      const entry = await recordPartyPayment(db, ctx(), {
        partyId: party.id,
        accountId: bankId,
        direction: "in",
        amount: 9_800,
        discount: 200,
        date: Date.now(),
      });
      expect(await balance(party.id)).toBe(0);
      expect(await getAccountBalance(db, { businessId, accountId: bankId })).toBe(980_000);

      const discount = (await db.select().from(ledgerEvents).where(eq(ledgerEvents.refType, "settlement_discount")))[0]!;
      expect(discount).toMatchObject({ amountDelta: -20_000, refId: entry.id });
      expect(await db.select().from(accountLedger).where(eq(accountLedger.refType, "settlement_discount"))).toHaveLength(0);

      // On the statement the discount always follows its payment (they share a moment).
      for (let i = 0; i < 5; i++) {
        await recordPartyPayment(db, ctx(), {
          partyId: party.id,
          accountId: bankId,
          direction: "out",
          amount: 10,
          date: Date.now(),
        });
        await recordPartyPayment(db, ctx(), {
          partyId: party.id,
          accountId: bankId,
          direction: "in",
          amount: 5,
          discount: 5,
          date: Date.now(),
        });
      }
      const rows = (await getPartyStatement(db, { businessId, partyId: party.id, dateStart: 0, dateEnd: Date.now() + DAY })).rows;
      const at = new Map(rows.map((r, i) => [r.id, i]));
      for (const r of rows.filter((x) => x.refType === "settlement_discount"))
        expect(at.get(r.id)!).toBeGreaterThan(at.get(r.refId!)!);
    });

    it("a supplier's discount lowers what we owe them", async () => {
      const party = await createParty(db, ctx(), { name: "Supplier", type: "supplier", openingBalance: -5_000 });
      await recordPartyPayment(db, ctx(), {
        partyId: party.id,
        accountId: bankId,
        direction: "out",
        amount: 4_950,
        discount: 50,
        date: Date.now(),
      });
      expect(await balance(party.id)).toBe(0);
      expect(await getAccountBalance(db, { businessId, accountId: bankId })).toBe(-495_000);
    });

    it("refuses a discount bigger than what's left after the payment, and saves nothing", async () => {
      const party = await createParty(db, ctx(), { name: "Ali", type: "customer", openingBalance: 1_000 });
      await expect(
        recordPartyPayment(db, ctx(), {
          partyId: party.id,
          accountId: bankId,
          direction: "in",
          amount: 900,
          discount: 101,
          date: Date.now(),
        }),
      ).rejects.toThrow("The discount can't be more than Rs 100.00 still owed after this payment.");
      // Paying more than owed leaves nothing to discount.
      await expect(
        recordPartyPayment(db, ctx(), {
          partyId: party.id,
          accountId: bankId,
          direction: "in",
          amount: 1_200,
          discount: 1,
          date: Date.now(),
        }),
      ).rejects.toThrow("Rs 0.00 still owed");
      expect(await balance(party.id)).toBe(100_000);
      expect(await getAccountBalance(db, { businessId, accountId: bankId })).toBe(0);
    });

    it("editing a payment reverses its old discount and posts the new one; deleting reverses both", async () => {
      const party = await createParty(db, ctx(), { name: "Ali", type: "customer", openingBalance: 1_000 });
      const date = Date.now();
      const entry = await recordPartyPayment(db, ctx(), {
        partyId: party.id,
        accountId: bankId,
        direction: "in",
        amount: 900,
        discount: 100,
        date,
      });
      expect(await balance(party.id)).toBe(0);

      const edited = await editPartyPayment(db, ctx(), {
        entryId: entry.id,
        partyId: party.id,
        accountId: bankId,
        direction: "in",
        amount: 950,
        discount: 20,
        date,
      });
      expect(await balance(party.id)).toBe(3_000);

      await deletePartyPayment(db, ctx(), edited.id, { reason: "mistake" });
      expect(await balance(party.id)).toBe(100_000);
      expect(await getAccountBalance(db, { businessId, accountId: bankId })).toBe(0);

      // The deleted and edited payments and their discounts left the khata with their undo rows
      // (plans/research/bills.md "Deleted bills"): only the opening balance is left.
      const statement = await getPartyStatement(db, { businessId, partyId: party.id, dateStart: 0, dateEnd: date + DAY });
      expect(statement.rows.map((r) => r.refType)).toEqual(["opening_balance"]);
      expect(statement.closingBalance).toBe(100_000);
    });

    it("an edit may keep a discount that the original payment made room for", async () => {
      const party = await createParty(db, ctx(), { name: "Ali", type: "customer", openingBalance: 1_000 });
      const date = Date.now();
      const entry = await recordPartyPayment(db, ctx(), {
        partyId: party.id,
        accountId: bankId,
        direction: "in",
        amount: 900,
        discount: 100,
        date,
      });
      // Same figures again: the old pair is reversed first, so Rs 100 is still free to discount.
      await editPartyPayment(db, ctx(), {
        entryId: entry.id,
        partyId: party.id,
        accountId: bankId,
        direction: "in",
        amount: 900,
        discount: 100,
        date,
        notes: "fixed note",
      });
      expect(await balance(party.id)).toBe(0);
    });
  });

  describe("cheques", () => {
    const today = () => {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      return d.getTime();
    };

    async function customerOwing(rupees: number) {
      return createParty(db, ctx(), { name: "Ali", type: "customer", openingBalance: rupees });
    }

    it("a received cheque waits without touching the khata; clearing posts the receipt to the bank", async () => {
      const party = await customerOwing(10_000);
      const cheque = await recordCheque(db, ctx(), {
        partyId: party.id,
        direction: "in",
        number: "001234",
        bank: "HBL",
        amount: 10_000,
        chequeDate: today(),
      });
      expect(cheque.status).toBe("pending");
      expect(await balance(party.id)).toBe(1_000_000);

      const cleared = await clearCheque(db, ctx(), { chequeId: cheque.id, accountId: bankId, date: Date.now() });
      expect(cleared).toMatchObject({ status: "cleared", accountId: bankId });
      expect(await balance(party.id)).toBe(0);
      expect(await getAccountBalance(db, { businessId, accountId: bankId })).toBe(1_000_000);

      const statement = await getPartyStatement(db, { businessId, partyId: party.id, dateStart: 0, dateEnd: Date.now() + DAY });
      expect(statement.rows.find((r) => r.refType === "cheque")).toMatchObject({
        chequeNumber: "001234",
        amountDelta: -1_000_000,
      });
    });

    it("a cheque we give a supplier lowers what we owe and takes money out of the bank", async () => {
      const party = await createParty(db, ctx(), { name: "Supplier", type: "supplier", openingBalance: -3_000 });
      const cheque = await recordCheque(db, ctx(), {
        partyId: party.id,
        direction: "out",
        number: "77",
        bank: "Meezan",
        amount: 3_000,
        chequeDate: today(),
      });
      await clearCheque(db, ctx(), { chequeId: cheque.id, accountId: bankId, date: Date.now() });
      expect(await balance(party.id)).toBe(0);
      expect(await getAccountBalance(db, { businessId, accountId: bankId })).toBe(-300_000);
    });

    it("clears only between the cheque's date and now, and only once", async () => {
      const party = await customerOwing(5_000);
      const cheque = await recordCheque(db, ctx(), {
        partyId: party.id,
        direction: "in",
        number: "1",
        bank: "HBL",
        amount: 5_000,
        chequeDate: today() - 2 * DAY,
      });
      const dated = new Date(today() - 2 * DAY).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
      await expect(clearCheque(db, ctx(), { chequeId: cheque.id, accountId: bankId, date: today() - 3 * DAY })).rejects.toThrow(
        `This cheque is dated ${dated}. It can be cleared on or after that day.`,
      );
      await expect(clearCheque(db, ctx(), { chequeId: cheque.id, accountId: bankId, date: Date.now() + DAY })).rejects.toThrow(
        "can't be marked cleared on a future date",
      );
      expect(await getAccountBalance(db, { businessId, accountId: bankId })).toBe(0);
      await clearCheque(db, ctx(), { chequeId: cheque.id, accountId: bankId, date: today() - 2 * DAY });
      await expect(clearCheque(db, ctx(), { chequeId: cheque.id, accountId: bankId, date: Date.now() })).rejects.toThrow(
        "already cleared",
      );
      expect(await getAccountBalance(db, { businessId, accountId: bankId })).toBe(500_000);
    });

    it("a post-dated cheque can't clear today", async () => {
      const party = await customerOwing(5_000);
      const cheque = await recordCheque(db, ctx(), {
        partyId: party.id,
        direction: "in",
        number: "2",
        bank: "HBL",
        amount: 5_000,
        chequeDate: today() + 10 * DAY,
      });
      await expect(clearCheque(db, ctx(), { chequeId: cheque.id, accountId: bankId, date: Date.now() })).rejects.toThrow(
        "It can be cleared on or after that day.",
      );
    });

    it("refuses the same cheque twice, but a cancelled one may be entered again", async () => {
      const party = await customerOwing(5_000);
      const first = await recordCheque(db, ctx(), {
        partyId: party.id,
        direction: "in",
        number: "55",
        bank: "HBL",
        amount: 100,
        chequeDate: today(),
      });
      await expect(
        recordCheque(db, ctx(), {
          partyId: party.id,
          direction: "in",
          number: "55",
          bank: "hbl",
          amount: 100,
          chequeDate: today(),
        }),
      ).rejects.toThrow("Cheque 55 (hbl) is already recorded.");
      // The same number from another bank, or one we gave, is a different cheque.
      await recordCheque(db, ctx(), {
        partyId: party.id,
        direction: "in",
        number: "55",
        bank: "UBL",
        amount: 100,
        chequeDate: today(),
      });
      await recordCheque(db, ctx(), {
        partyId: party.id,
        direction: "out",
        number: "55",
        bank: "HBL",
        amount: 100,
        chequeDate: today(),
      });
      await cancelCheque(db, ctx(), first.id, { reason: "mistake" });
      await recordCheque(db, ctx(), {
        partyId: party.id,
        direction: "in",
        number: "55",
        bank: "HBL",
        amount: 100,
        chequeDate: today(),
      });
    });

    it("a bounce after clearing undoes the receipt and can add the bank's charge to the khata", async () => {
      const party = await customerOwing(10_000);
      const cheque = await recordCheque(db, ctx(), {
        partyId: party.id,
        direction: "in",
        number: "9",
        bank: "HBL",
        amount: 10_000,
        chequeDate: today(),
      });
      await clearCheque(db, ctx(), { chequeId: cheque.id, accountId: bankId, date: Date.now() });
      const bounced = await bounceCheque(db, ctx(), {
        chequeId: cheque.id,
        reason: "Insufficient funds",
        charge: 500,
        date: Date.now(),
      });
      expect(bounced).toMatchObject({ status: "bounced", bounceReason: "Insufficient funds" });
      expect(await balance(party.id)).toBe(1_050_000);
      expect(await getAccountBalance(db, { businessId, accountId: bankId })).toBe(0);
      await expect(bounceCheque(db, ctx(), { chequeId: cheque.id, date: Date.now() })).rejects.toThrow("already marked bounced");
    });

    it("deposited again after a bounce, it can clear again; only the live clearing is reversed on a second bounce", async () => {
      const party = await customerOwing(10_000);
      const cheque = await recordCheque(db, ctx(), {
        partyId: party.id,
        direction: "in",
        number: "9",
        bank: "HBL",
        amount: 10_000,
        chequeDate: today(),
      });
      await clearCheque(db, ctx(), { chequeId: cheque.id, accountId: bankId, date: Date.now() });
      await bounceCheque(db, ctx(), { chequeId: cheque.id, date: Date.now() });
      await expect(clearCheque(db, ctx(), { chequeId: cheque.id, accountId: bankId, date: Date.now() })).rejects.toThrow(
        "Deposit it again",
      );

      expect((await redepositCheque(db, ctx(), cheque.id)).status).toBe("pending");
      await clearCheque(db, ctx(), { chequeId: cheque.id, accountId: bankId, date: Date.now() });
      expect(await balance(party.id)).toBe(0);
      await bounceCheque(db, ctx(), { chequeId: cheque.id, date: Date.now() });
      expect(await balance(party.id)).toBe(1_000_000);
      expect(await getAccountBalance(db, { businessId, accountId: bankId })).toBe(0);
    });

    it("a pending cheque that bounces posts nothing but the charge; charges are for received cheques only", async () => {
      const party = await customerOwing(1_000);
      const got = await recordCheque(db, ctx(), {
        partyId: party.id,
        direction: "in",
        number: "1",
        bank: "HBL",
        amount: 1_000,
        chequeDate: today(),
      });
      await bounceCheque(db, ctx(), { chequeId: got.id, date: Date.now() });
      expect(await balance(party.id)).toBe(100_000);

      const gave = await recordCheque(db, ctx(), {
        partyId: party.id,
        direction: "out",
        number: "2",
        bank: "HBL",
        amount: 1_000,
        chequeDate: today(),
      });
      await expect(bounceCheque(db, ctx(), { chequeId: gave.id, charge: 100, date: Date.now() })).rejects.toThrow(
        "only be added for cheques you received",
      );
      expect((await listCheques(db, businessId, { partyId: party.id, status: "pending" })).map((c) => c.id)).toEqual([gave.id]);
    });

    it("cancels a waiting or bounced cheque, never a cleared one; redeposit only after a bounce", async () => {
      const party = await customerOwing(1_000);
      const a = await recordCheque(db, ctx(), {
        partyId: party.id,
        direction: "in",
        number: "1",
        bank: "HBL",
        amount: 100,
        chequeDate: today(),
      });
      await expect(redepositCheque(db, ctx(), a.id)).rejects.toThrow("Only a bounced cheque");
      expect((await cancelCheque(db, ctx(), a.id, { reason: "mistake" })).status).toBe("cancelled");
      await expect(cancelCheque(db, ctx(), a.id, { reason: "mistake" })).rejects.toThrow("already cancelled");
      await expect(clearCheque(db, ctx(), { chequeId: a.id, accountId: bankId, date: Date.now() })).rejects.toThrow(
        "was cancelled",
      );

      const b = await recordCheque(db, ctx(), {
        partyId: party.id,
        direction: "in",
        number: "2",
        bank: "HBL",
        amount: 100,
        chequeDate: today(),
      });
      await clearCheque(db, ctx(), { chequeId: b.id, accountId: bankId, date: Date.now() });
      await expect(cancelCheque(db, ctx(), b.id, { reason: "mistake" })).rejects.toThrow("mark it bounced");
    });

    it("lists cheques soonest first with the party's name, and stays inside its own shop", async () => {
      const party = await customerOwing(1_000);
      await recordCheque(db, ctx(), {
        partyId: party.id,
        direction: "in",
        number: "later",
        bank: "HBL",
        amount: 100,
        chequeDate: today() + 5 * DAY,
      });
      await recordCheque(db, ctx(), {
        partyId: party.id,
        direction: "in",
        number: "sooner",
        bank: "HBL",
        amount: 100,
        chequeDate: today(),
      });
      const list = await listCheques(db, businessId);
      expect(list.map((c) => [c.number, c.partyName])).toEqual([
        ["sooner", "Ali"],
        ["later", "Ali"],
      ]);

      const other = (await insertRow(db, businesses, { name: "Other", businessType: "retail" }))!.id;
      expect(await listCheques(db, other)).toEqual([]);
      await expect(
        clearCheque(db, { businessId: other }, { chequeId: list[0]!.id, accountId: bankId, date: Date.now() }),
      ).rejects.toThrow("Cheque not found.");
      await expect(
        recordCheque(
          db,
          { businessId: other },
          { partyId: party.id, direction: "in", number: "x", bank: "x", amount: 1, chequeDate: today() },
        ),
      ).rejects.toThrow("Party not found.");
    });
  });

  describe("reminders to send", () => {
    const later = Date.now() + 40 * DAY;

    it("lists overdue customers who haven't opted out, aren't covered by waiting cheques, and weren't reminded this week", async () => {
      const due = await createParty(db, ctx(), { name: "Due", type: "customer", openingBalance: 1_000 });
      const optedOut = await createParty(db, ctx(), {
        name: "Opted out",
        type: "customer",
        openingBalance: 1_000,
        remindersOff: true,
      });
      const covered = await createParty(db, ctx(), { name: "Covered", type: "customer", openingBalance: 1_000 });
      const partlyCovered = await createParty(db, ctx(), { name: "Partly", type: "customer", openingBalance: 1_000 });
      const reminded = await createParty(db, ctx(), { name: "Reminded", type: "customer", openingBalance: 1_000 });
      await createParty(db, ctx(), { name: "We owe", type: "both", openingBalance: -1_000 });
      await recordCheque(db, ctx(), {
        partyId: covered.id,
        direction: "in",
        number: "1",
        bank: "HBL",
        amount: 1_000,
        chequeDate: later,
      });
      await recordCheque(db, ctx(), {
        partyId: partlyCovered.id,
        direction: "in",
        number: "2",
        bank: "HBL",
        amount: 400,
        chequeDate: later,
      });
      await markPartyReminded(db, businessId, reminded.id, later - 2 * DAY);

      const { rows } = await getReceivablesAgeing(db, businessId, { asOf: later });
      const byName = Object.fromEntries(rows.map((r) => [r.name, r]));
      expect(
        rows
          .filter((r) => r.dueForReminder)
          .map((r) => r.name)
          .sort(),
      ).toEqual(["Due", "Partly"]);
      expect(byName["Covered"]).toMatchObject({ pendingCheques: 100_000, dueForReminder: false });
      expect(byName["Opted out"]).toMatchObject({ remindersOff: true, dueForReminder: false });
      expect(byName["Reminded"]!.lastRemindedAt).toBe(later - 2 * DAY);
      expect(byName["We owe"]).toBeUndefined();
      expect(optedOut.remindersOff).toBe(true);

      // Not overdue yet → not due, whatever else.
      expect((await getReceivablesAgeing(db, businessId, { asOf: Date.now() })).rows.some((r) => r.dueForReminder)).toBe(false);
      // A week after the last reminder, they're back on the list.
      expect(
        (await getReceivablesAgeing(db, businessId, { asOf: later + 5 * DAY, partyId: reminded.id })).rows[0]!.dueForReminder,
      ).toBe(true);
      expect(due.id).toBeTruthy();
    });

    it("marking a party reminded is scoped to its shop", async () => {
      const party = await createParty(db, ctx(), { name: "A", type: "customer", openingBalance: 1 });
      const other = (await insertRow(db, businesses, { name: "Other", businessType: "retail" }))!.id;
      await expect(markPartyReminded(db, other, party.id)).rejects.toThrow("Party not found.");
      const after = await markPartyReminded(db, businessId, party.id, 123);
      expect(after.lastRemindedAt).toBe(123);
    });
  });

  it("a bounced cheque's reversal carries the cheque number and what it undid", async () => {
    const party = await createParty(db, ctx(), { name: "Ali", type: "customer", openingBalance: 100 });
    const cheque = await recordCheque(db, ctx(), {
      partyId: party.id,
      direction: "in",
      number: "777",
      bank: "HBL",
      amount: 100,
      chequeDate: Date.now() - DAY,
    });
    await clearCheque(db, ctx(), { chequeId: cheque.id, accountId: bankId, date: Date.now() - 1000 });
    await bounceCheque(db, ctx(), { chequeId: cheque.id, charge: 5, date: Date.now() });
    await recordPartyPayment(db, ctx(), {
      partyId: party.id,
      accountId: bankId,
      direction: "in",
      amount: 10,
      date: Date.now() + 1000,
    });
    const { rows } = await getPartyStatement(db, { businessId, partyId: party.id, dateStart: 0, dateEnd: Date.now() + DAY });
    const pick = (r: (typeof rows)[number]) => ({
      refType: r.refType,
      chequeNumber: r.chequeNumber,
      reversedRefType: r.reversedRefType,
    });
    expect(rows.map(pick)).toEqual(
      expect.arrayContaining([
        { refType: "cheque", chequeNumber: "777", reversedRefType: null },
        { refType: "reversal", chequeNumber: "777", reversedRefType: "cheque" },
        { refType: "cheque_charge", chequeNumber: "777", reversedRefType: null },
        { refType: "payment", chequeNumber: null, reversedRefType: null },
      ]),
    );
    expect(rows).toHaveLength(5);
  });

  it("only cheque rows carry a cheque number on the statement", async () => {
    const party = await createParty(db, ctx(), { name: "Ali", type: "customer", openingBalance: 100 });
    await recordPartyPayment(db, ctx(), { partyId: party.id, accountId: bankId, direction: "in", amount: 50, date: Date.now() });
    const statement = await getPartyStatement(db, { businessId, partyId: party.id, dateStart: 0, dateEnd: Date.now() + DAY });
    expect(statement.rows.map((r) => r.chequeNumber)).toEqual([null, null]);
    expect(
      await db
        .select()
        .from(ledgerEvents)
        .where(and(eq(ledgerEvents.partyId, party.id), eq(ledgerEvents.refType, "cheque"))),
    ).toHaveLength(0);
  });
});
