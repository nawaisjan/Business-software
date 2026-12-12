import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, warehouses, items, parties, accounts, saleItems, users } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "./create-sale";
import { recordSalePayment } from "./record-sale-payment";
import { voidSale } from "./void-sale";
import { getStockLevel } from "../inventory/get-stock-level";
import { getPartyBalance } from "../ledger/get-party-balance";
import { getAccountBalance } from "../accounts/get-account-balance";
import { insertRow } from "../lib/db";
import { createSaleReturn } from "../returns/create-sale-return";
import { getSaleDetail } from "./get-sale-detail";
import { replaceSale } from "./replace-sale";
import { countDeletedByStaff } from "../alerts/alerts";
import { getVoidsAndReturns } from "../books/more-reports";

describe("voidSale (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashAccountId: string;
  let itemId: string;
  let partyId: string;

  beforeEach(async () => {
    db = await createTestDb();
    const business = await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" });
    businessId = business!.id;
    const warehouse = await insertRow(db, warehouses, { businessId, name: "Main" });
    warehouseId = warehouse!.id;
    const cashAccount = await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" });
    cashAccountId = cashAccount!.id;
    const item = await insertRow(db, items, { businessId, name: "Cup", salePrice: 50000 });
    itemId = item!.id;
    const party = await insertRow(db, parties, { businessId, name: "Ali", type: "customer" });
    partyId = party!.id;
  });

  it("reverses stock, party balance, and cash received for a fully paid credit sale", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 1000, receivingAccountId: cashAccountId },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(-2);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(100000);

    const voided = await voidSale(db, { businessId }, sale.id);

    expect(voided.voidedAt).not.toBeNull();
    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(0);
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(0);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(0);
  });

  it("also reverses a payment collected later via recordSalePayment", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
    await recordSalePayment(db, { businessId }, { saleId: sale.id, amount: 1000, accountId: cashAccountId, date: Date.now() });
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(100000);

    await voidSale(db, { businessId }, sale.id);

    expect(await getPartyBalance(db, { businessId, partyId })).toBe(0);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(0);
  });

  it("reverses stock and cash for a walk-in (no-party) sale without touching any party ledger", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1", amountReceived: 1000, receivingAccountId: cashAccountId },
      { partyId: null, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "pos" },
    );

    await voidSale(db, { businessId }, sale.id);

    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(0);
    expect(await getAccountBalance(db, { businessId, accountId: cashAccountId })).toBe(0);
  });

  it("refuses to void the same sale twice", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
    );
    await voidSale(db, { businessId }, sale.id);
    await expect(voidSale(db, { businessId }, sale.id)).rejects.toThrow();
  });

  it("throws for a sale that doesn't belong to the given business", async () => {
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "invoice" },
    );
    const otherBusiness = await insertRow(db, businesses, { name: "Other Shop", businessType: "retail" });

    await expect(voidSale(db, { businessId: otherBusiness!.id }, sale.id)).rejects.toThrow();
  });
});

describe("voidSale with a return (integration)", () => {
  it("is refused once the bill has a return, so stock and khata aren't counted twice", async () => {
    const db = await createTestDb();
    const businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "retail" }))!.id;
    const warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    const cashAccountId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" }))!.id;
    const itemId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 50000 }))!.id;
    const partyId = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" }))!.id;
    const sale = await createSale(
      db,
      { businessId, warehouseId, invoiceNumber: "INV-1" },
      { partyId, date: Date.now(), items: [{ itemId, qty: 2, unitPrice: 500 }], channel: "invoice" },
    );
    const [line] = await db.select().from(saleItems).where(eq(saleItems.saleId, sale.id));
    await createSaleReturn(
      db,
      { businessId, warehouseId, cashAccountId, allowWithoutReceipt: false },
      { saleId: sale.id, date: Date.now(), refundMethod: "khata", lines: [{ saleItemId: line!.id, qty: 1, restock: true }] },
    );
    await expect(voidSale(db, { businessId }, sale.id)).rejects.toThrow("This bill has a return");
    // Nothing changed: 2 sold, 1 back on the shelf; Ali owes for 1.
    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(-1);
    expect(await getPartyBalance(db, { businessId, partyId })).toBe(50000);
  });
});

describe("deleted bills: details and the owner's notification (integration)", () => {
  it("the bill shows who deleted it and why, and both bills of a Bring back name each other", async () => {
    const db = await createTestDb();
    const businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "retail" }))!.id;
    const warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    const itemId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 50000 }))!.id;
    const sana = (await insertRow(db, users, { businessId, name: "Sana", role: "admin", pinHash: "x" }))!.id;
    const owner = (await insertRow(db, users, { businessId, name: "Owner", role: "owner", pinHash: "x" }))!.id;
    const bill = (n: string, extra: Record<string, unknown> = {}) =>
      createSale(
        db,
        { businessId, warehouseId, invoiceNumber: n },
        { partyId: null, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 500 }], channel: "pos", payments: [], ...extra },
      );

    const cash = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" }))!.id;
    const paid = (n: string, extra: Record<string, unknown> = {}) =>
      bill(n, { payments: [{ accountId: cash, amount: 500 }], ...extra });
    const a = await paid("A-1");
    await voidSale(db, { businessId, userId: sana }, a.id, { reason: "test" });
    const again = await paid("A-2", { remadeFromSaleId: a.id });

    expect((await getSaleDetail(db, { businessId, saleId: a.id }))!.deleted).toEqual({
      byName: "Sana",
      reason: "test",
      note: null,
      remadeAs: "A-2",
    });
    expect((await getSaleDetail(db, { businessId, saleId: again.id }))!).toMatchObject({ deleted: null, remadeFrom: "A-1" });

    // The owner hears about staff deletes, not their own; the staff member doesn't see their own.
    const b = await paid("A-3");
    await voidSale(db, { businessId, userId: owner }, b.id, { reason: "mistake" });
    const c = await paid("A-4");
    await replaceSale(db, { businessId, warehouseId, invoiceNumber: "A-4B", createdBy: sana }, c.id, {
      partyId: null,
      date: Date.now(),
      items: [{ itemId, qty: 1, unitPrice: 500 }],
      channel: "pos",
      payments: [{ accountId: cash, amount: 500 }],
    });
    expect(await countDeletedByStaff(db, businessId, owner, Date.now())).toBe(1); // A-1 only (not an edit)
    expect(await countDeletedByStaff(db, businessId, sana, Date.now())).toBe(0);
    expect(await countDeletedByStaff(db, businessId, owner, Date.now() + 8 * 86_400_000)).toBe(0); // a week later

    // The owner's report: the two deletes with who and why; A-4 was edited, not deleted.
    const report = await getVoidsAndReturns(db, businessId, { start: 0, end: Date.now() + 1000 });
    expect(report.map((r) => [r.number, r.byName, r.why?.reason])).toEqual(
      expect.arrayContaining([
        ["A-1", "Sana", "test"],
        ["A-3", "Owner", "mistake"],
      ]),
    );
    expect(report.map((r) => r.number)).not.toContain("A-4");
  });
});
