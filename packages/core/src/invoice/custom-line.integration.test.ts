import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, warehouses, items, accounts, stockLedger } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "./create-sale";
import { getSaleDetail } from "./get-sale-detail";
import { saleSetsPrices } from "./sale-discount";
import { listItemsWithStock } from "../inventory/list-items-with-stock";
import { customItemId } from "../inventory/custom-item";
import { getReturnableSale } from "../returns/get-returnable-sale";
import { createSaleReturn } from "../returns/create-sale-return";
import { getSaleReturnDetail } from "../returns/get-sale-return-detail";
import { insertRow } from "../lib/db";
import { replaceSale } from "./replace-sale";

/** A price for something not in the item list (plans/research/pos-ui.md, Round 3). */
describe("custom sale lines (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let cupId: string;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash In Hand", type: "cash" }))!.id;
    cupId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 50000 }))!.id;
  });

  const sell = (lines: { itemId?: string; name?: string; qty: number; unitPrice: number }[], total: number) =>
    createSale(
      db,
      { businessId, warehouseId, amountReceived: total, receivingAccountId: cashId },
      { partyId: null, date: Date.now(), items: lines, channel: "pos" },
    );

  it("sells a named line as the shop's one Other item, with its own name on the bill", async () => {
    const sale = await sell(
      [
        { itemId: cupId, qty: 1, unitPrice: 500 },
        { name: "Plastic bag", qty: 2, unitPrice: 10 },
      ],
      520,
    );
    expect(sale.total).toBe(52000);
    const detail = await getSaleDetail(db, { businessId, saleId: sale.id });
    expect(detail!.lines.map((l) => [l.itemName, l.qty, l.lineTotal])).toEqual([
      ["Cup", 1, 50000],
      ["Plastic bag", 2, 2000],
    ]);
    expect(detail!.lines[1]!.itemId).toBe(customItemId(businessId));

    // A second custom line reuses the same item.
    await sell([{ name: "Gift wrap", qty: 1, unitPrice: 50 }], 50);
    const others = await db
      .select()
      .from(items)
      .where(eq(items.id, customItemId(businessId)));
    expect(others).toHaveLength(1);
    expect(others[0]).toMatchObject({ name: "Other item", isService: true });
  });

  it("moves no stock and stays out of the item lists", async () => {
    await sell([{ name: "Plastic bag", qty: 3, unitPrice: 10 }], 30);
    const moves = await db
      .select()
      .from(stockLedger)
      .where(eq(stockLedger.itemId, customItemId(businessId)));
    expect(moves).toHaveLength(0);
    const listed = await listItemsWithStock(db, { businessId });
    expect(listed.map((i) => i.name)).toEqual(["Cup"]);
  });

  it("needs either an item or a name on each line, not both", async () => {
    await expect(sell([{ qty: 1, unitPrice: 10 }], 10)).rejects.toThrow(/item, or a name/);
    await expect(sell([{ itemId: cupId, name: "Cup", qty: 1, unitPrice: 500 }], 500)).rejects.toThrow(/item, or a name/);
    await expect(sell([{ name: "  ", qty: 1, unitPrice: 10 }], 10)).rejects.toThrow(/name/);
  });

  it("sets its own price, so it needs the same permission as a discount", async () => {
    expect(await saleSetsPrices(db, businessId, { items: [{ name: "Plastic bag", qty: 1, unitPrice: 10 }] })).toBe(true);
    expect(await saleSetsPrices(db, businessId, { items: [{ itemId: cupId, qty: 1, unitPrice: 500 }] })).toBe(false);
  });

  it("keeps its name through a return and on the credit note", async () => {
    const sale = await sell([{ name: "Plastic bag", qty: 2, unitPrice: 10 }], 20);
    const returnable = await getReturnableSale(db, businessId, sale.id);
    const line = returnable!.lines[0]!;
    expect(line.itemName).toBe("Plastic bag");
    const ret = await createSaleReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: false },
      {
        saleId: sale.id,
        date: Date.now(),
        refundMethod: "cash",
        lines: [{ saleItemId: line.saleItemId, qty: 1, restock: true }],
      },
    );
    const note = await getSaleReturnDetail(db, { businessId, returnId: ret.id });
    expect(note!.lines.map((l) => [l.itemName, l.qty])).toEqual([["Plastic bag", 1]]);
  });

  it("keeps the name when the bill is edited (sent again as a custom line)", async () => {
    const sale = await sell([{ name: "Plastic bag", qty: 1, unitPrice: 10 }], 10);
    const detail = await getSaleDetail(db, { businessId, saleId: sale.id });
    expect(detail!.lines[0]!.lineName).toBe("Plastic bag");
    const replacement = await replaceSale(
      db,
      { businessId, warehouseId, amountReceived: 20, receivingAccountId: cashId },
      sale.id,
      { partyId: null, date: Date.now(), items: [{ name: "Plastic bag", qty: 2, unitPrice: 10 }], channel: "invoice" },
    );
    const after = await getSaleDetail(db, { businessId, saleId: replacement.id });
    expect(after!.lines.map((l) => [l.itemName, l.qty])).toEqual([["Plastic bag", 2]]);
  });
});
