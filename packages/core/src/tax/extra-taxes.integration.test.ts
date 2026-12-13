import { describe, it, expect, beforeEach } from "vitest";
import { asc, eq } from "drizzle-orm";
import { businesses, warehouses, items, parties, accounts, saleItems, saleReturnItems } from "@business-suite/db/schema";
import { booked, forgetBooks } from "../test-utils/books";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { createSale } from "../invoice/create-sale";
import { voidSale } from "../invoice/void-sale";
import { getSaleDetail } from "../invoice/get-sale-detail";
import { updateItem } from "../inventory/update-item";
import { createSaleReturn } from "../returns/create-sale-return";
import { getPartyBalance } from "../ledger/get-party-balance";
import { createParty } from "../ledger/create-party";
import { updateParty } from "../ledger/update-party";
import { getSalesTaxReport, getSalesTaxRegister } from "../books/sales-tax-report";
import { postHistoryToBooks } from "../books/post-history";
import { importPartyRowSchema } from "../validation/import.schema";
import { listTaxTypes, updateTaxSettings } from "./tax-types";

/** Further tax (buyers with no STRN) and advance income tax 236H (plans/research/fbr-integration.md). */
describe("further tax and 236H (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let soapId: string;
  let oilId: string;
  const now = Date.now();
  const period = { start: now - 86_400_000, end: now + 86_400_000 };

  const customer = (details: { strn?: string; advanceTax?: boolean } = {}) =>
    insertRow(db, parties, {
      businessId,
      name: "Dealer",
      type: "customer",
      strn: details.strn ?? null,
      advanceTax: details.advanceTax ?? false,
    }).then((p) => p.id);
  /** Two soaps at Rs 150 (18%) and one oil at Rs 590 (tax paid by its maker), on khata. */
  const sell = (partyId: string | null, extra: { charges?: number } = {}) =>
    createSale(
      db,
      // A walk-in pays in full; a customer's bill goes on khata.
      { businessId, warehouseId, ...(partyId ? {} : { amountReceived: 100_000, receivingAccountId: cashId }) },
      {
        partyId,
        date: now,
        channel: "invoice",
        ...extra,
        items: [
          { itemId: soapId, qty: 2, unitPrice: 150 },
          { itemId: oilId, qty: 1, unitPrice: 590 },
        ],
      },
    );
  const linesOf = (saleId: string) =>
    db.select().from(saleItems).where(eq(saleItems.saleId, saleId)).orderBy(asc(saleItems.position));

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Wholesale", businessType: "general_store" })).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" })).id;
    soapId = (await insertRow(db, items, { businessId, name: "Soap", salePrice: 15000 })).id;
    oilId = (await insertRow(db, items, { businessId, name: "Cooking oil", salePrice: 59000 })).id;
    // Tax on top, further tax 4%, 236H 0.5%.
    await updateTaxSettings(db, businessId, {
      salesTaxEnabled: true,
      pricesIncludeTax: false,
      furtherTaxPercent: 4,
      advanceTaxPercent: 0.5,
    });
    const printed = (await listTaxTypes(db, { businessId })).find((t) => t.name === "Already in printed price")!.id;
    await updateItem(db, { businessId }, oilId, { name: "Cooking oil", salePrice: 590, taxTypeId: printed });
  });

  it("settings keep their rates; a save that leaves them out changes nothing", async () => {
    await updateTaxSettings(db, businessId, { salesTaxEnabled: true, pricesIncludeTax: false, province: "punjab" });
    const [shop] = await db.select().from(businesses).where(eq(businesses.id, businessId));
    expect(shop).toMatchObject({ furtherTaxRate: 400, advanceTaxRate: 50, province: "punjab" });
  });

  it("a walk-in bill gets neither tax", async () => {
    const sale = await sell(null);
    expect(sale).toMatchObject({ tax: 5400, furtherTax: 0, advanceTax: 0, total: 94400 });
  });

  it("a registered buyer (STRN) pays no further tax", async () => {
    const sale = await sell(await customer({ strn: "3277876123456" }));
    expect(sale).toMatchObject({ furtherTax: 0, advanceTax: 0, total: 94400 });
  });

  it("an unregistered dealer: further tax on taxed lines only, 236H on the goods with their taxes, books and khata agree", async () => {
    const dealer = await customer({ advanceTax: true });
    const sale = await sell(dealer, { charges: 100 });
    // Soap Rs 300 + Rs 54 tax + Rs 12 further tax; oil's tax was paid by its maker, so no further tax on it.
    expect((await linesOf(sale.id)).map((l) => [l.tax, l.furtherTax, l.amount])).toEqual([
      [5400, 1200, 36600],
      [0, 0, 59000],
    ]);
    // 236H: 0.5% of Rs 956 (goods with taxes) = Rs 4.78; not on the Rs 100 delivery.
    expect(sale).toMatchObject({ tax: 5400, furtherTax: 1200, advanceTax: 478, charges: 10000, total: 106078 });
    expect(await getPartyBalance(db, { businessId, partyId: dealer })).toBe(106078);
    expect((await booked(db, "sale", sale.id)).byAccount).toMatchObject({
      "Customers owe you": 106078,
      Sales: -99000,
      "Sales tax collected": -6600,
      "Advance income tax collected": -478,
    });

    const detail = await getSaleDetail(db, { businessId, saleId: sale.id });
    expect(detail).toMatchObject({ furtherTax: 1200, advanceTax: 478, partyAdvanceTax: true });
    expect(detail!.lines.map((l) => l.furtherTax)).toEqual([1200, 0]);
  });

  it("prices include tax: further tax still goes on top", async () => {
    await updateTaxSettings(db, businessId, { salesTaxEnabled: true, pricesIncludeTax: true });
    const sale = await createSale(
      db,
      { businessId, warehouseId },
      { partyId: await customer(), date: now, channel: "invoice", items: [{ itemId: soapId, qty: 2, unitPrice: 118 }] },
    );
    // Rs 236 holds Rs 200 + Rs 36 tax; 4% of Rs 200 = Rs 8 added.
    expect(sale).toMatchObject({ tax: 3600, furtherTax: 800, advanceTax: 0, total: 24400 });
  });

  it("with sales tax off, 236H is still charged and further tax is not", async () => {
    await updateTaxSettings(db, businessId, { salesTaxEnabled: false, pricesIncludeTax: false });
    const sale = await sell(await customer({ advanceTax: true }));
    // 0.5% of Rs 890.
    expect(sale).toMatchObject({ tax: 0, furtherTax: 0, advanceTax: 445, total: 89445 });
  });

  it("returns give back their share of both taxes; everything back is exactly the bill", async () => {
    const dealer = await customer({ advanceTax: true });
    const sale = await sell(dealer);
    const [soap, oil] = await linesOf(sale.id);
    const giveBack = (lines: { saleItemId: string; qty: number }[]) =>
      createSaleReturn(
        db,
        { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: false },
        { saleId: sale.id, date: now, refundMethod: "khata", lines: lines.map((l) => ({ ...l, restock: false })) },
      );
    const first = await giveBack([{ saleItemId: soap!.id, qty: 1 }]);
    expect(first).toMatchObject({ tax: 2700, furtherTax: 600 });
    expect((await db.select().from(saleReturnItems).where(eq(saleReturnItems.returnId, first.id)))[0]).toMatchObject({
      refund: 18300,
      tax: 2700,
      furtherTax: 600,
    });
    expect(first.total).toBe(18300 + first.advanceTax);
    expect((await booked(db, "sale_return", first.id)).byAccount).toMatchObject({
      Sales: 15000,
      "Sales tax collected": 3300,
      "Advance income tax collected": first.advanceTax,
    });

    const rest = await giveBack([
      { saleItemId: soap!.id, qty: 1 },
      { saleItemId: oil!.id, qty: 1 },
    ]);
    expect(first.total + rest.total).toBe(sale.total);
    expect(first.tax + rest.tax).toBe(sale.tax);
    expect(first.furtherTax + rest.furtherTax).toBe(sale.furtherTax);
    expect(first.advanceTax + rest.advanceTax).toBe(sale.advanceTax);
    expect(await getPartyBalance(db, { businessId, partyId: dealer })).toBe(0);
  });

  it("the sales tax report adds further tax to what's paid and still matches the books", async () => {
    await sell(await customer({ advanceTax: true }));
    const report = await getSalesTaxReport(db, businessId, period);
    expect(report).toMatchObject({ outputTax: 5400, furtherTax: 1200, inputTax: 0, toPay: 6600 });
    expect(report.books.outputTax).toBe(report.outputTax + report.furtherTax);
    const { lines } = await getSalesTaxRegister(db, businessId, { register: "sales", ...period });
    expect(lines.map((l) => [l.value, l.tax, l.furtherTax])).toEqual([
      [30000, 5400, 1200],
      [59000, 0, 0],
    ]);
  });

  it("a deleted bill takes both taxes back out", async () => {
    const dealer = await customer({ advanceTax: true });
    const sale = await sell(dealer);
    await voidSale(db, { businessId }, sale.id);
    expect(await getPartyBalance(db, { businessId, partyId: dealer })).toBe(0);
    const report = await getSalesTaxReport(db, businessId, period);
    expect(report).toMatchObject({ outputTax: 0, furtherTax: 0, toPay: 0 });
    expect(report.books.outputTax).toBe(0);
  });

  it("rebuilding the books from history books both taxes the same way", async () => {
    const sale = await sell(await customer({ advanceTax: true }));
    const before = (await booked(db, "sale", sale.id)).byAccount;
    await forgetBooks(db);
    await postHistoryToBooks(db, businessId);
    expect((await booked(db, "sale", sale.id)).byAccount).toEqual(before);
  });

  it("a customer's STRN, province and 236H switch save, and an edit that leaves the switch out keeps it", async () => {
    const party = await createParty(
      db,
      { businessId },
      {
        name: "Retailer",
        type: "customer",
        openingBalance: 0,
        strn: " 3277876123456 ",
        province: "sindh",
        advanceTax: true,
      },
    );
    expect(party).toMatchObject({ strn: "3277876123456", province: "sindh", advanceTax: true });
    const { after } = await updateParty(db, businessId, { partyId: party.id, name: "Retailer", strn: "" });
    expect(after).toMatchObject({ strn: null, province: null, advanceTax: true });
  });

  it("imports read the province however it's written", () => {
    const province = (v: string) => importPartyRowSchema.safeParse({ name: "A", province: v });
    expect(
      ["Punjab", "KPK", "Khyber Pakhtunkhwa", "ICT", "Gilgit-Baltistan", "Azad Jammu and Kashmir"].map(
        (v) => province(v).data?.province,
      ),
    ).toEqual(["punjab", "kpk", "kpk", "islamabad", "gilgit_baltistan", "ajk"]);
    expect(province("Lahore").success).toBe(false);
  });
});
