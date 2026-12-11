import { describe, it, expect, beforeEach } from "vitest";
import { and, asc, eq } from "drizzle-orm";
import { businesses, warehouses, items, parties, accounts, saleItems, sales, ledgerEvents } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createSale } from "../invoice/create-sale";
import { updateItem } from "../inventory/update-item";
import { listTaxTypes, saveTaxType, updateTaxSettings } from "./tax-types";

describe("sales tax on a sale (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let soapId: string;
  let oilId: string;
  let flourId: string;
  let cashId: string;
  const now = Date.now();
  const typeId = async (name: string) => (await listTaxTypes(db, { businessId })).find((t) => t.name === name)!.id;
  const sell = (extra: { discountFlat?: number; partyId?: string | null } = {}) =>
    createSale(
      db,
      { businessId, warehouseId, amountReceived: 10_000, receivingAccountId: cashId },
      {
        partyId: extra.partyId ?? null,
        date: now,
        channel: "pos",
        discountFlat: extra.discountFlat,
        items: [
          { itemId: soapId, qty: 2, unitPrice: 118 },
          { itemId: oilId, qty: 1, unitPrice: 590 },
          { itemId: flourId, qty: 1, unitPrice: 1200 },
        ],
      },
    );
  const linesOf = (saleId: string) => db.select().from(saleItems).where(eq(saleItems.saleId, saleId)).orderBy(asc(saleItems.position));

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" })).id;
    soapId = (await insertRow(db, items, { businessId, name: "Soap", salePrice: 11800 })).id;
    oilId = (await insertRow(db, items, { businessId, name: "Cooking oil", salePrice: 59000 })).id;
    flourId = (await insertRow(db, items, { businessId, name: "Flour 10kg", salePrice: 120000 })).id;
  });

  it("a shop without sales tax: no tax anywhere, nothing marked on the bill", async () => {
    const sale = await sell();
    expect(sale).toMatchObject({ subtotal: 202600, tax: 0, total: 202600, pricesIncludeTax: null });
    expect((await linesOf(sale.id)).map((l) => [l.taxRate, l.taxKind, l.tax, l.amount])).toEqual([
      [null, null, 0, 23600],
      [null, null, 0, 59000],
      [null, null, 0, 120000],
    ]);
  });

  it("prices include tax: the total stays the shelf price; each line keeps its rate, kind, tax and amount", async () => {
    await updateTaxSettings(db, businessId, { salesTaxEnabled: true, pricesIncludeTax: true });
    await updateItem(db, { businessId }, oilId, { name: "Cooking oil", salePrice: 590, taxTypeId: await typeId("Already in printed price") });
    await updateItem(db, { businessId }, flourId, { name: "Flour 10kg", salePrice: 1200, taxTypeId: await typeId("Exempt") });

    const sale = await sell();
    // Soap Rs 236 incl. 18% → Rs 200 + Rs 36 tax; oil's tax was paid by the maker; flour is exempt.
    expect(sale).toMatchObject({ subtotal: 202600, tax: 3600, total: 202600, pricesIncludeTax: true });
    expect((await linesOf(sale.id)).map((l) => [l.lineTotal, l.discount, l.taxRate, l.taxKind, l.tax, l.amount])).toEqual([
      [23600, 0, 1800, "charged", 3600, 23600],
      [59000, 0, 1800, "paid_before", 0, 59000],
      [120000, 0, 0, "exempt", 0, 120000],
    ]);
  });

  it("tax on top: added to the bill, and the khata gets the full total", async () => {
    await updateTaxSettings(db, businessId, { salesTaxEnabled: true, pricesIncludeTax: false });
    const customer = (await insertRow(db, parties, { businessId, name: "Ali", type: "customer" })).id;
    const sale = await sell({ discountFlat: 26, partyId: customer });
    // Rs 2,026 − Rs 26 = Rs 2,000, the discount spread by share, every line at the default 18%.
    const lines = await linesOf(sale.id);
    expect(lines.reduce((s, l) => s + l.discount, 0)).toBe(2600);
    expect(lines.reduce((s, l) => s + l.tax, 0)).toBe(sale.tax);
    expect(lines.reduce((s, l) => s + l.amount!, 0)).toBe(sale.total);
    expect(sale.tax).toBe(36000); // 18% of Rs 2,000
    expect(sale.total).toBe(236000);
    const [khata] = await db
      .select()
      .from(ledgerEvents)
      .where(and(eq(ledgerEvents.refId, sale.id), eq(ledgerEvents.refType, "sale")));
    expect(khata!.amountDelta).toBe(236000);
  });

  it("changing a tax type later never changes a saved bill", async () => {
    await updateTaxSettings(db, businessId, { salesTaxEnabled: true, pricesIncludeTax: true });
    const sale = await sell();
    const before = await linesOf(sale.id);
    const standard = await typeId("Standard");
    await saveTaxType(db, { businessId }, { id: standard, name: "Standard", ratePercent: 25, kind: "charged" });
    await updateTaxSettings(db, businessId, { salesTaxEnabled: false, pricesIncludeTax: false });
    expect(await linesOf(sale.id)).toEqual(before);
    const [saved] = await db.select().from(sales).where(eq(sales.id, sale.id));
    expect(saved).toMatchObject({ tax: sale.tax, total: sale.total, pricesIncludeTax: true });
  });

  it("the screen can't change the tax: core reads the items' types itself", async () => {
    await updateTaxSettings(db, businessId, { salesTaxEnabled: true, pricesIncludeTax: false });
    const sale = await createSale(
      db,
      { businessId, warehouseId, amountReceived: 1000, receivingAccountId: cashId },
      // An old till still sending a bill-level tax %: ignored.
      { partyId: null, date: now, channel: "pos", items: [{ itemId: soapId, qty: 1, unitPrice: 100 }], taxPercent: 0 } as never,
    );
    expect(sale).toMatchObject({ tax: 1800, total: 11800 });
  });
});
