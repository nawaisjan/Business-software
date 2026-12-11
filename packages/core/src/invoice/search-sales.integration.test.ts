import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, parties } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { createSale } from "./create-sale";
import { voidSale } from "./void-sale";
import { searchSales } from "./search-sales";
import { insertRow } from "../lib/db";

describe("searchSales (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let itemId: string;
  let aliId: string;

  const sell = (partyId: string | null, invoiceNumber: string, date = Date.now()) =>
    createSale(
      db,
      {
        businessId,
        warehouseId,
        invoiceNumber,
        amountReceived: partyId ? 0 : 1000,
        receivingAccountId: partyId ? undefined : "x",
      },
      { partyId, date, channel: "invoice", items: [{ itemId, qty: 1, unitPrice: 10 }] },
    );

  beforeEach(async () => {
    db = await createTestDb();
    const business = await insertRow(db, businesses, { name: "Shop", businessType: "retail" });
    businessId = business!.id;
    const warehouse = await insertRow(db, warehouses, { businessId, name: "Main" });
    warehouseId = warehouse!.id;
    const item = await insertRow(db, items, { businessId, name: "Cup", salePrice: 1000 });
    itemId = item!.id;
    const ali = await insertRow(db, parties, { businessId, name: "Ali Traders", type: "customer" });
    aliId = ali!.id;
    const bilal = await insertRow(db, parties, { businessId, name: "Bilal 50% Store", type: "customer" });
    await sell(aliId, "A-000123", 1000);
    await sell(aliId, "A-000124", 2000);
    await sell(bilal!.id, "A-000200", 3000);
  });

  it("finds by part of the invoice number, newest first", async () => {
    const rows = await searchSales(db, { businessId, query: "12" });
    expect(rows.map((r) => r.invoiceNumber)).toEqual(["A-000124", "A-000123"]);
  });

  it("finds by customer name, case-insensitively", async () => {
    const rows = await searchSales(db, { businessId, query: "ali" });
    expect(rows.map((r) => r.partyName)).toEqual(["Ali Traders", "Ali Traders"]);
  });

  it("treats % and _ literally", async () => {
    expect((await searchSales(db, { businessId, query: "50%" })).map((r) => r.invoiceNumber)).toEqual(["A-000200"]);
    expect(await searchSales(db, { businessId, query: "A_0" })).toEqual([]);
  });

  it("puts the bill with exactly the scanned number first, even when newer bills contain it", async () => {
    await sell(aliId, "A-00012", 500); // oldest; "A-000123" and "A-000124" contain its number
    expect((await searchSales(db, { businessId, query: "a-00012", limit: 1 })).map((r) => r.invoiceNumber)).toEqual(["A-00012"]);
    expect((await searchSales(db, { businessId, query: "A-00012" })).map((r) => r.invoiceNumber)).toEqual([
      "A-00012",
      "A-000124",
      "A-000123",
    ]);
  });

  it("includes voided sales, flagged", async () => {
    const [row] = await searchSales(db, { businessId, query: "A-000123" });
    await voidSale(db, { businessId }, row!.id);
    const [again] = await searchSales(db, { businessId, query: "A-000123" });
    expect(again!.voidedAt).not.toBeNull();
  });

  it("returns nothing for an empty query, respects the limit, and scopes to the business", async () => {
    expect(await searchSales(db, { businessId, query: "   " })).toEqual([]);
    expect((await searchSales(db, { businessId, query: "", recentWhenEmpty: true })).map((r) => r.invoiceNumber)).toEqual([
      "A-000200",
      "A-000124",
      "A-000123",
    ]);
    expect(await searchSales(db, { businessId, query: "A-", limit: 2 })).toHaveLength(2);
    const other = await insertRow(db, businesses, { name: "Other", businessType: "retail" });
    expect(await searchSales(db, { businessId: other!.id, query: "A-" })).toEqual([]);
  });
});
