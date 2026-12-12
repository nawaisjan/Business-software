import { describe, it, expect, beforeEach } from "vitest";
import { and, eq } from "drizzle-orm";
import { businesses, items, ledgerAccounts, parties, warehouses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createAccount } from "./create-account";
import { updateAccount, closeAccount } from "./update-account";
import { listAccountsWithBalance } from "./list-accounts-with-balance";
import { transferMoney } from "./transfer-money";
import { getAccountBalance } from "./get-account-balance";
import { recordPartyPayment, deletePartyPayment } from "../ledger/record-party-payment";
import { createSale } from "../invoice/create-sale";
import { getStartingBalances } from "../books/starting-balances";

describe("accounts: wallet, rename and close (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let cashId: string;
  let bankId: string;
  let customerId: string;
  const now = Date.now();

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
    cashId = (await createAccount(db, { businessId }, { name: "Cash In Hand", type: "cash", openingBalance: 1000 })).id;
    bankId = (await createAccount(db, { businessId }, { name: "Meezan", type: "bank", openingBalance: 500 })).id;
    customerId = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" }))!.id;
  });
  const balance = (accountId: string) => getAccountBalance(db, { businessId, accountId });
  const move = (fromAccountId: string, toAccountId: string, amount: number) =>
    transferMoney(db, { businessId }, { fromAccountId, toAccountId, amount, date: now });
  const pay = (accountId: string, amount = 100) =>
    recordPartyPayment(db, { businessId }, { partyId: customerId, accountId, direction: "in", amount, date: now });

  it("adds a wallet with its number; a name already used (any case, closed too) is refused", async () => {
    const wallet = await createAccount(
      db,
      { businessId },
      { name: "  JazzCash   Shop ", type: "wallet", accountNumber: "0300 1234567" },
    );
    expect(wallet).toMatchObject({ name: "JazzCash Shop", type: "wallet", accountNumber: "0300 1234567" });
    // A form sends its own parsed values back: no number arrives as null.
    const plain = await createAccount(db, { businessId }, { name: "HBL", type: "bank", accountNumber: null });
    expect(plain.accountNumber).toBeNull();
    await expect(
      updateAccount(db, businessId, { id: plain.id, name: "HBL", type: "bank", accountNumber: null }),
    ).resolves.toBeTruthy();
    await expect(createAccount(db, { businessId }, { name: "meezan", type: "bank" })).rejects.toThrow("already exists");
    await move(bankId, cashId, 500);
    await closeAccount(db, businessId, { id: bankId, closed: true });
    await expect(createAccount(db, { businessId }, { name: "MEEZAN", type: "bank" })).rejects.toThrow("Reopen it instead");
    // Another shop may use the same name.
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "retail" }))!.id;
    await expect(createAccount(db, { businessId: other }, { name: "Meezan", type: "bank" })).resolves.toBeTruthy();
  });

  it("a sale paid into a wallet is recorded as a wallet payment", async () => {
    const warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    const cupId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 20000 }))!.id;
    const wallet = await createAccount(db, { businessId }, { name: "Easypaisa", type: "wallet" });
    const sale = await createSale(
      db,
      { businessId, warehouseId, cashAccountId: cashId },
      {
        partyId: null,
        date: now,
        channel: "pos",
        items: [{ itemId: cupId, qty: 1, unitPrice: 200 }],
        payments: [{ accountId: wallet.id, amount: 200 }],
      },
    );
    expect(sale).toMatchObject({ paymentMode: "wallet", paymentStatus: "paid" });
  });

  it("rename keeps the history and renames the books' account; cash stays cash", async () => {
    await pay(bankId);
    const updated = await updateAccount(db, businessId, {
      id: bankId,
      name: "Meezan Bank",
      type: "wallet",
      accountNumber: "PK36",
    });
    expect(updated).toMatchObject({ name: "Meezan Bank", type: "wallet", accountNumber: "PK36" });
    expect(await balance(bankId)).toBe(60000);
    const [mirror] = await db
      .select({ name: ledgerAccounts.name })
      .from(ledgerAccounts)
      .where(and(eq(ledgerAccounts.businessId, businessId), eq(ledgerAccounts.accountId, bankId)));
    expect(mirror?.name).toBe("Meezan Bank");

    await expect(updateAccount(db, businessId, { id: bankId, name: "cash in hand", type: "bank" })).rejects.toThrow(
      "already exists",
    );
    await expect(updateAccount(db, businessId, { id: cashId, name: "Galla", type: "bank" })).rejects.toThrow("stays a cash");
    await expect(updateAccount(db, businessId, { id: bankId, name: "X", type: "cash" })).rejects.toThrow("stays a cash");
    // Same name, other case: allowed (it's the same account).
    await expect(updateAccount(db, businessId, { id: bankId, name: "MEEZAN BANK", type: "bank" })).resolves.toBeTruthy();
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "retail" }))!.id;
    await expect(updateAccount(db, other, { id: bankId, name: "Mine", type: "bank" })).rejects.toThrow("no longer exists");
  });

  it("closing needs a zero balance and never applies to cash; a closed account takes no new money", async () => {
    await expect(closeAccount(db, businessId, { id: cashId, closed: true })).rejects.toThrow("can't be closed");
    await expect(closeAccount(db, businessId, { id: bankId, closed: true })).rejects.toThrow(
      "Meezan still has Rs 500.00. Move the money out first.",
    );
    await move(bankId, cashId, 500);
    const closed = await closeAccount(db, businessId, { id: bankId, closed: true });
    expect(closed.archivedAt).not.toBeNull();

    // Pickers don't see it; the Cash & Bank page can.
    expect((await listAccountsWithBalance(db, { businessId })).map((a) => a.id)).toEqual([cashId]);
    expect((await listAccountsWithBalance(db, { businessId, includeClosed: true })).map((a) => a.id)).toEqual([cashId, bankId]);
    expect((await getStartingBalances(db, businessId)).accounts.map((a) => a.id)).toEqual([cashId]);

    await expect(move(cashId, bankId, 10)).rejects.toThrow("Meezan is closed");
    await expect(pay(bankId)).rejects.toThrow("Meezan is closed");
    expect(await balance(bankId)).toBe(0);

    // Reopened, it works again.
    await closeAccount(db, businessId, { id: bankId, closed: false });
    await expect(pay(bankId)).resolves.toBeTruthy();
  });

  it("a payment into an account closed later can still be deleted (the correction goes through)", async () => {
    const entry = await pay(bankId, 200);
    await move(bankId, cashId, 700);
    await closeAccount(db, businessId, { id: bankId, closed: true });
    await deletePartyPayment(db, { businessId }, entry.id, { reason: "mistake" });
    expect(await balance(bankId)).toBe(-20000);
  });
});
