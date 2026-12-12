import { describe, it, expect, beforeEach } from "vitest";
import { accounts, auditLog, businesses, items, parties, users, warehouses } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createSale } from "./create-sale";
import { createPurchase } from "./create-purchase";
import { recordSalePayment } from "./record-sale-payment";
import { replaceSale } from "./replace-sale";
import { voidSale } from "./void-sale";
import { getBillHistory } from "./bill-history";
import { createSaleReturn } from "../returns/create-sale-return";
import { createPurchaseReturn } from "../returns/create-purchase-return";
import { getReturnableSale } from "../returns/get-returnable-sale";
import { getReturnablePurchase } from "../returns/get-returnable-purchase";

describe("a bill's history (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let soap: string;
  let ali: string;
  let mills: string;
  let sana: string;
  let owner: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "retail" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" })).id;
    soap = (await insertRow(db, items, { businessId, name: "Soap", salePrice: 10000 })).id;
    ali = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" })).id;
    mills = (await insertRow(db, parties, { businessId, name: "Mills", type: "supplier" })).id;
    sana = (await insertRow(db, users, { businessId, name: "Sana", role: "cashier", pinHash: "x" })).id;
    owner = (await insertRow(db, users, { businessId, name: "Owner", role: "owner", pinHash: "x" })).id;
  });

  const input = (qty: number) => ({
    partyId: ali,
    date: Date.now(),
    channel: "invoice" as const,
    items: [{ itemId: soap, qty, unitPrice: 100 }],
  });
  const ctx = () => ({ businessId, warehouseId, cashAccountId: cashId });
  const history = (kind: "sale" | "purchase", id: string) => getBillHistory(db, { businessId, kind, id });

  it("shows who created it, payments taken later and returns, newest first", async () => {
    const sale = await createSale(db, { ...ctx(), createdBy: sana }, input(5));
    await recordSalePayment(
      db,
      { businessId, createdBy: owner },
      { saleId: sale.id, amount: 200, accountId: cashId, date: Date.now() },
    );
    const line = (await getReturnableSale(db, businessId, sale.id))!.lines[0]!;
    const ret = await createSaleReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: false, createdBy: sana },
      {
        saleId: sale.id,
        date: Date.now(),
        refundMethod: "khata",
        lines: [{ saleItemId: line.saleItemId, qty: 1, restock: true }],
      },
    );

    const events = (await history("sale", sale.id))!;
    expect(events).toEqual([
      expect.objectContaining({ kind: "return", by: "Sana", amount: 10000, number: ret.returnNumber }),
      expect.objectContaining({ kind: "payment", by: "Owner", amount: 20000, account: "Cash In Hand" }),
      expect.objectContaining({ kind: "created", by: "Sana", amount: 50000 }),
    ]);
  });

  it("shows the delete, newest first", async () => {
    const sale = await createSale(db, { ...ctx(), createdBy: sana }, input(5));
    await voidSale(db, { businessId, userId: owner }, sale.id, { reason: "mistake" });
    await insertRow(db, auditLog, {
      businessId,
      userName: "Owner",
      action: "sale.void",
      entityType: "sale",
      entityId: sale.id,
      summary: "Voided",
    });
    expect((await history("sale", sale.id))!.map((e) => [e.kind, e.by])).toEqual([
      ["voided", "Owner"],
      ["created", "Sana"],
    ]);
  });

  it("an edit links both bills: the old one says what replaced it, the new one what it replaces", async () => {
    const original = await createSale(db, { ...ctx(), createdBy: sana }, input(1));
    const edited = await replaceSale(db, { ...ctx(), createdBy: owner }, original.id, input(2));
    expect(await history("sale", original.id)).toEqual([
      expect.objectContaining({ kind: "edited", number: edited.invoiceNumber, saleId: edited.id }),
      expect.objectContaining({ kind: "created", by: "Sana" }),
    ]);
    expect(await history("sale", edited.id)).toEqual([
      expect.objectContaining({ kind: "replaces", number: original.invoiceNumber, saleId: original.id, by: "Owner" }),
      expect.objectContaining({ kind: "created", by: "Owner", amount: 20000 }),
    ]);
  });

  it("edits from before bills were linked are read from the activity log; a bill with no names still shows", async () => {
    const sale = await createSale(db, ctx(), input(1));
    await voidSale(db, { businessId }, sale.id);
    await insertRow(db, auditLog, {
      businessId,
      userName: "Owner",
      action: "sale.replace",
      entityType: "sale",
      entityId: sale.id,
      summary: "Edited a sale",
      details: JSON.stringify({ originalSaleId: sale.id, newSaleId: "x", newInvoiceNumber: "A-000099" }),
    });
    expect(await history("sale", sale.id)).toEqual([
      expect.objectContaining({ kind: "edited", by: "Owner", number: "A-000099", saleId: "x" }),
      expect.objectContaining({ kind: "created", by: null }),
    ]);
  });

  it("a purchase shows who entered it and its returns; another shop's bill isn't found", async () => {
    const purchase = await createPurchase(
      db,
      { businessId, warehouseId, createdBy: owner },
      { partyId: mills, date: Date.now(), items: [{ itemId: soap, qty: 10, unitCost: 50 }] },
    );
    const line = (await getReturnablePurchase(db, businessId, purchase.id))!.lines[0]!;
    await createPurchaseReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId, createdBy: sana },
      {
        purchaseId: purchase.id,
        date: Date.now(),
        refundMethod: "khata",
        lines: [{ purchaseItemId: line.purchaseItemId, qty: 2 }],
      },
    );
    expect(await history("purchase", purchase.id)).toEqual([
      expect.objectContaining({ kind: "return", by: "Sana", amount: 10000 }),
      expect.objectContaining({ kind: "created", by: "Owner", amount: 50000 }),
    ]);
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "retail" })).id;
    expect(await getBillHistory(db, { businessId: other, kind: "purchase", id: purchase.id })).toBeNull();
    expect(await getBillHistory(db, { businessId: other, kind: "sale", id: purchase.id })).toBeNull();
  });
});
