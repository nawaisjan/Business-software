import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createPurchase } from "./create-purchase";
import { getPurchaseDetail } from "./get-purchase-detail";
import { getStockLevel } from "../inventory/get-stock-level";
import { getPartyBalance } from "../ledger/get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";
import { insertRow } from "../lib/db";

describe("createPurchase (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashAccountId: string;
  let itemId: string;
  let supplierId: string;

  beforeEach(async () => {
    db = await createTestDb();
    const business = await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" });
    businessId = business!.id;
    const warehouse = await insertRow(db, warehouses, { businessId, name: "Main" });
    warehouseId = warehouse!.id;
    const cashAccount = await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" });
    cashAccountId = cashAccount!.id;
    const item = await insertRow(db, items, { businessId, name: "Cup", salePrice: 50000, purchasePrice: 30000 });
    itemId = item!.id;
    const supplier = await insertRow(db, parties, { businessId, name: "Supplier Co", type: "supplier" });
    supplierId = supplier!.id;
  });

  it("increases stock and puts the full amount on the supplier's balance as payable when unpaid", async () => {
    await createPurchase(
      db,
      { businessId, warehouseId },
      { partyId: supplierId, date: Date.now(), items: [{ itemId, qty: 5, unitCost: 300 }] },
    );
    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(5);
    expect(await getPartyBalance(db, { businessId, partyId: supplierId })).toBe(-150000);
  });

  it("a fully paid cash purchase decreases cash-in-hand and leaves no payable", async () => {
    await createPurchase(
      db,
      { businessId, warehouseId, amountPaid: 1500, payingAccountId: cashAccountId },
      { partyId: supplierId, date: Date.now(), items: [{ itemId, qty: 5, unitCost: 300 }] },
    );
    expect(await getPartyBalance(db, { businessId, partyId: supplierId })).toBe(0);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(-150000);
  });

  it("a cash purchase with no supplier on the bill still decreases cash-in-hand", async () => {
    const purchase = await createPurchase(
      db,
      { businessId, warehouseId, amountPaid: 1500, payingAccountId: cashAccountId },
      { partyId: null, date: Date.now(), items: [{ itemId, qty: 5, unitCost: 300 }] },
    );
    expect(purchase.paymentStatus).toBe("paid");
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(-150000);
  });

  it("throws if amountPaid is set without a payingAccountId", async () => {
    await expect(
      createPurchase(
        db,
        { businessId, warehouseId, amountPaid: 300 },
        { partyId: null, date: Date.now(), items: [{ itemId, qty: 1, unitCost: 300 }] },
      ),
    ).rejects.toThrow();
  });

  it("a partial payment leaves the remainder as payable", async () => {
    await createPurchase(
      db,
      { businessId, warehouseId, amountPaid: 900, payingAccountId: cashAccountId },
      { partyId: supplierId, date: Date.now(), items: [{ itemId, qty: 5, unitCost: 300 }] },
    );
    expect(await getPartyBalance(db, { businessId, partyId: supplierId })).toBe(-60000);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(-90000);
  });

  it("rejects a purchase with zero items", async () => {
    await expect(
      createPurchase(db, { businessId, warehouseId }, { partyId: supplierId, date: Date.now(), items: [] }),
    ).rejects.toThrow();
  });

  it("keeps each line's description, trimmed; none when left out", async () => {
    const line = { itemId, qty: 1, unitCost: 300 };
    const purchase = await createPurchase(
      db,
      { businessId, warehouseId },
      { partyId: supplierId, date: Date.now(), items: [{ ...line, description: " Batch 12 " }, line] },
    );
    const detail = await getPurchaseDetail(db, { businessId, purchaseId: purchase.id });
    expect(detail!.lines.map((l) => l.description)).toEqual(["Batch 12", null]);
  });

  it("pays from the account chosen on the bill, into the chosen warehouse", async () => {
    const bank = await insertRow(db, accounts, { businessId, name: "Meezan Bank", type: "bank" });
    const godown = await insertRow(db, warehouses, { businessId, name: "Godown" });
    await createPurchase(
      db,
      { businessId, warehouseId, amountPaid: 1500, payingAccountId: cashAccountId },
      {
        partyId: supplierId,
        date: Date.now(),
        items: [{ itemId, qty: 5, unitCost: 300 }],
        payingAccountId: bank!.id,
        warehouseId: godown!.id,
      },
    );
    expect(await getAccountBalance(db, { businessId, accountId: bank!.id })).toBe(-150000);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(0);
    expect(await getStockLevel(db, { businessId, warehouseId: godown!.id, itemId })).toBe(5);
  });
});
