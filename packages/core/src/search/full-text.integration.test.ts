import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, items, parties, warehouses, accounts } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { searchItemIds, searchPartyIds, toFtsQuery } from "./full-text";
import { listItemsWithStock } from "../inventory/list-items-with-stock";
import { listPartiesWithBalance } from "../ledger/list-parties-with-balance";
import { createParty } from "../ledger/create-party";
import { createSale } from "../invoice/create-sale";
import { searchSales } from "../invoice/search-sales";
import { insertRow } from "../lib/db";

describe("toFtsQuery", () => {
  it("makes every word a prefix and strips FTS syntax", async () => {
    expect(toFtsQuery("Pana 500")).toBe('"pana"* "500"*');
    expect(toFtsQuery('PAN-500 "x" * OR')).toBe('"pan"* "500"* "x"* "or"*');
    expect(toFtsQuery('  ^:() ')).toBeNull();
    // Symbols MariaDB's boolean mode can't take are dropped; Urdu with diacritics stays whole.
    expect(toFtsQuery("% # & ! ? $ = | ` ' 50% off")).toBe('"50"* "off"*');
    expect(toFtsQuery("دالِ چنا")).toBe('"دالِ"* "چنا"*');
  });
  it("turns phone-looking words into national digits for parties only", async () => {
    expect(toFtsQuery("0300-123", { phones: true })).toBe('"300123"*');
    expect(toFtsQuery("+92 300 1234567", { phones: true })).toBe('"3001234567"*');
    expect(toFtsQuery("0300 123", { phones: true })).toBe('"300123"*');
    expect(toFtsQuery("+923001234567", { phones: true })).toBe('"3001234567"*');
    expect(toFtsQuery("0300-123")).toBe('"0300"* "123"*');
  });
});

describe("full-text search (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let other: string;
  const item = async (name: string, extra: Partial<typeof items.$inferInsert> = {}, biz?: string) =>
    (await insertRow(db, items, { businessId: biz ?? businessId, name, salePrice: 100, ...extra }))!.id;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "pharmacy" }))!.id;
    other = (await insertRow(db, businesses, { name: "Other", businessType: "other" }))!.id;
  });

  it("finds items by word prefixes in any order, name matches first, never another shop's", async () => {
    const panadol = await item("Panadol 500mg Tablets", { sku: "PAN-500", category: "Pain relief" });
    const extra = await item("Panadol Extra");
    const syrup = await item("Cough Syrup", { category: "Panadol range" });
    await item("Panadol 500mg Tablets", {}, other);
    const pana = await searchItemIds(db, businessId, "pana");
    expect(new Set(pana)).toEqual(new Set([panadol, extra, syrup]));
    expect(pana.at(-1)).toBe(syrup); // a category-only hit ranks below name hits
    expect(await searchItemIds(db, businessId, "500 pan")).toEqual([panadol]);
    expect(await searchItemIds(db, businessId, "pan-500")).toEqual([panadol]);
    expect(await searchItemIds(db, businessId, "relief")).toEqual([panadol]);
  });

  it("finds medicines by their formula, name matches first, and keeps up with formula changes", async () => {
    const calpol = await item("Calpol Syrup", { formula: "Paracetamol 125mg/5ml" });
    const panadol = await item("Panadol", { formula: "Paracetamol 500mg" });
    const named = await item("Paracetamol 500mg Tablets");
    await item("Brufen", { formula: "Ibuprofen 400mg" });
    const hits = await searchItemIds(db, businessId, "paracetamol");
    expect(new Set(hits)).toEqual(new Set([calpol, panadol, named]));
    expect(hits[0]).toBe(named); // the name match ranks above formula matches
    expect(await searchItemIds(db, businessId, "paracetamol 500")).toEqual(expect.arrayContaining([panadol, named]));
    // Editing the formula moves the item in and out of the results.
    await db.update(items).set({ formula: "Ibuprofen 200mg" }).where(eq(items.id, panadol));
    expect(await searchItemIds(db, businessId, "paracetamol")).not.toContain(panadol);
    expect(await searchItemIds(db, businessId, "ibuprofen 200")).toEqual([panadol]);
    // "Contains" fallback looks at the formula too.
    expect(await searchItemIds(db, businessId, "profen 200")).toEqual([panadol]);
  });

  it("falls back to 'contains' when no word starts that way", async () => {
    const id = await item("Panadol");
    expect(await searchItemIds(db, businessId, "dol")).toEqual([id]);
    expect(await searchItemIds(db, businessId, "zzz")).toEqual([]);
    // Only symbols: nothing to look up, and never a query the database rejects.
    expect(await searchItemIds(db, businessId, "%")).toEqual([]);
    expect(await searchItemIds(db, businessId, "50%")).toEqual([]);
  });

  it("keeps the index in step with renames", async () => {
    const id = await item("Brufen");
    await db.update(items).set({ name: "Ibuprofen", sku: "IBU" }).where(eq(items.id, id));
    expect(await searchItemIds(db, businessId, "brufen")).toEqual([]);
    expect(await searchItemIds(db, businessId, "ibu")).toEqual([id]);
  });

  it("finds parties by name, address or phone written any way", async () => {
    const ali = await createParty(db, { businessId }, { name: "Ali Khan", phone: "0300-1234567", address: "Anarkali", type: "customer", openingBalance: 0 });
    for (const q of ["ali", "khan al", "anark", "0300 123", "03001234567", "300123", "+92 300 1234567", "+923001234567"]) {
      expect(await searchPartyIds(db, businessId, q), q).toEqual([ali.id]);
    }
    await db.update(parties).set({ phone: "0311 9999999" }).where(eq(parties.id, ali.id));
    expect(await searchPartyIds(db, businessId, "0300")).toEqual([]);
    expect(await searchPartyIds(db, businessId, "0311")).toEqual([ali.id]);
    expect(await searchPartyIds(db, other, "ali")).toEqual([]);
  });

  it("lists and invoice search use the index (with stock/balances intact)", async () => {
    const wh = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    await db.insert(accounts).values({ businessId, name: "Cash", type: "cash" });
    await item("Panadol", { openingStock: 0 });
    await item("Disprin");
    const ali = await createParty(db, { businessId }, { name: "Ali", phone: "0300 1234567", type: "customer", openingBalance: 500 });
    await createParty(db, { businessId }, { name: "Bilal", type: "customer", openingBalance: 0 });
    expect((await listItemsWithStock(db, { businessId, search: "pana" })).map((i) => i.name)).toEqual(["Panadol"]);
    expect((await listItemsWithStock(db, { businessId })).length).toBe(2);
    const found = await listPartiesWithBalance(db, { businessId, search: "1234567" });
    expect(found).toEqual([expect.objectContaining({ name: "Ali", balance: 50_000 })]);
    const itemId = (await listItemsWithStock(db, { businessId, search: "disprin" }))[0]!.id;
    await createSale(db, { businessId, warehouseId: wh, invoiceNumber: "A-000001" }, { partyId: ali.id, date: Date.now(), items: [{ itemId, qty: 1, unitPrice: 10 }], channel: "pos", payments: [] });
    expect((await searchSales(db, { businessId, query: "0300" })).map((s) => s.invoiceNumber)).toEqual(["A-000001"]);
    expect((await searchSales(db, { businessId, query: "000001" })).map((s) => s.invoiceNumber)).toEqual(["A-000001"]);
    expect(await searchSales(db, { businessId, query: "bilal" })).toEqual([]);
  });
});
