import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { booked } from "../test-utils/books";
import { insertRow } from "../lib/db";
import { createParty } from "../ledger/create-party";
import { recordPartyPayment, editPartyPayment, deletePartyPayment } from "../ledger/record-party-payment";
import { recordCheque, clearCheque, bounceCheque } from "../ledger/cheques";
import { createAccount } from "../accounts/create-account";
import { createItem } from "../inventory/create-item";

describe("payments, cheques and starting balances in the books (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  const date = Date.UTC(2026, 10, 1);

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" })).id;
  });

  const party = (type: "customer" | "supplier", openingBalance: number) =>
    createParty(db, { businessId }, { name: type === "customer" ? "Ali" : "Distributor", type, openingBalance });

  it("starting balances: what a customer owes, cash in a new account, opening stock — all against the owner's starting money", async () => {
    const ali = await party("customer", 1000);
    expect((await booked(db, "opening_balance", ali.id)).byAccount).toEqual({
      "Customers owe you": 100000,
      "Owner's starting money": -100000,
    });
    const bank = await createAccount(db, { businessId }, { name: "Meezan Bank", type: "bank", openingBalance: 5000 });
    expect((await booked(db, "account", bank.id)).byAccount).toEqual({
      "Meezan Bank": 500000,
      "Owner's starting money": -500000,
    });
    const soap = await createItem(
      db,
      { businessId, warehouseId },
      { name: "Soap", salePrice: 150, purchasePrice: 100, openingStock: 5 },
    );
    expect((await booked(db, "item", soap.id)).byAccount).toEqual({ Stock: 50000, "Owner's starting money": -50000 });
    const free = await createItem(db, { businessId, warehouseId }, { name: "Sample", salePrice: 10, openingStock: 5 });
    expect((await booked(db, "item", free.id)).byAccount).toEqual({}); // no cost known: nothing to post
  });

  it("a customer pays with a settlement discount: the discount is a cost; a supplier's discount is income", async () => {
    const ali = await party("customer", 1000);
    const paid = await recordPartyPayment(
      db,
      { businessId },
      { partyId: ali.id, accountId: cashId, direction: "in", amount: 500, discount: 20, date },
    );
    expect(await booked(db, "party_payment", paid.id)).toEqual({
      byAccount: { "Customers owe you": -52000, "Cash In Hand": 50000, "Discounts to customers": 2000 },
      dates: [date],
    });

    const supplier = await party("supplier", -1000);
    const out = await recordPartyPayment(
      db,
      { businessId },
      { partyId: supplier.id, accountId: cashId, direction: "out", amount: 500, discount: 20, date },
    );
    expect((await booked(db, "party_payment", out.id)).byAccount).toEqual({
      "You owe suppliers": 52000,
      "Cash In Hand": -50000,
      "Discounts from suppliers": -2000,
    });
  });

  it("an edited payment is mirrored and posted again; a deleted one nets to zero", async () => {
    const ali = await party("customer", 1000);
    const paid = await recordPartyPayment(
      db,
      { businessId },
      { partyId: ali.id, accountId: cashId, direction: "in", amount: 500, discount: 20, date },
    );
    const edited = await editPartyPayment(
      db,
      { businessId },
      { entryId: paid.id, partyId: ali.id, accountId: cashId, direction: "in", amount: 300, date },
    );
    expect((await booked(db, "reversal", paid.id)).byAccount).toEqual({
      "Customers owe you": 52000,
      "Cash In Hand": -50000,
      "Discounts to customers": -2000,
    });
    expect((await booked(db, "party_payment", edited.id)).byAccount).toEqual({
      "Customers owe you": -30000,
      "Cash In Hand": 30000,
    });

    await deletePartyPayment(db, { businessId }, edited.id, { reason: "mistake" });
    expect((await booked(db, "reversal", edited.id)).byAccount).toEqual({ "Customers owe you": 30000, "Cash In Hand": -30000 });
  });

  it("a cheque posts only when it clears; a bounce undoes it and the bank's fee charged to the customer is income", async () => {
    const ali = await party("customer", 1000);
    const cheque = await recordCheque(
      db,
      { businessId },
      { partyId: ali.id, direction: "in", number: "123", bank: "HBL", amount: 800, chequeDate: date },
    );
    expect((await booked(db, "cheque", cheque.id)).byAccount).toEqual({});
    await clearCheque(db, { businessId }, { chequeId: cheque.id, accountId: cashId, date });
    expect((await booked(db, "cheque", cheque.id)).byAccount).toEqual({ "Customers owe you": -80000, "Cash In Hand": 80000 });

    const bouncedOn = Date.UTC(2026, 10, 3);
    await bounceCheque(db, { businessId }, { chequeId: cheque.id, charge: 300, date: bouncedOn });
    expect(await booked(db, "reversal", cheque.id)).toEqual({
      byAccount: { "Customers owe you": 80000, "Cash In Hand": -80000 },
      dates: [bouncedOn],
    });
    expect((await booked(db, "cheque_charge", cheque.id)).byAccount).toEqual({
      "Customers owe you": 30000,
      "Other income": -30000,
    });
  });
});
