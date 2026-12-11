import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { businesses, warehouses, items } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { recordStockChange } from "./record-stock-change";
import { listStockMoves } from "./list-stock-moves";

describe("listStockMoves (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let shop: string;
  let store: string;
  let tea: string;
  let sugar: string;
  const all = { start: 0, end: Date.now() + 60_000 };

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Test Shop", businessType: "retail" }))!.id;
    shop = (await insertRow(db, warehouses, { businessId, name: "Shop" }))!.id;
    store = (await insertRow(db, warehouses, { businessId, name: "Store" }))!.id;
    tea = (await insertRow(db, items, { businessId, name: "Tapal Tea", salePrice: 50000 }))!.id;
    sugar = (await insertRow(db, items, { businessId, name: "Sugar", salePrice: 15000 }))!.id;
    // A minute apart, so "newest first" has one right answer.
    vi.useFakeTimers({ toFake: ["Date"] });
    let at = Date.UTC(2026, 11, 1, 9);
    const move = (
      itemId: string,
      warehouseId: string,
      changeQty: number,
      reason: "opening_stock" | "sale" | "purchase" | "transfer_in" | "cost_revaluation",
    ) => {
      vi.setSystemTime((at += 60_000));
      return recordStockChange(db, { businessId, warehouseId, itemId, changeQty, reason });
    };
    await move(tea, shop, 20, "opening_stock");
    await move(tea, shop, -3, "sale");
    await move(sugar, store, 10, "purchase");
    await move(sugar, shop, 4, "transfer_in");
    await move(sugar, shop, 0, "cost_revaluation");
    vi.useRealTimers();
  });

  afterEach(() => vi.useRealTimers());

  it("lists every movement newest first, with item and warehouse names, leaving out value-only rows", async () => {
    const { rows, more } = await listStockMoves(db, businessId, all);
    expect(more).toBe(false);
    expect(rows).toHaveLength(4);
    expect(rows.map((r) => r.reason)).toEqual(["transfer_in", "purchase", "sale", "opening_stock"]);
    expect(rows[2]).toMatchObject({ itemName: "Tapal Tea", warehouseName: "Shop", changeQty: -3 });
  });

  it("filters by kind, warehouse and item search", async () => {
    expect((await listStockMoves(db, businessId, { ...all, kind: "sales" })).rows.map((r) => r.reason)).toEqual(["sale"]);
    expect((await listStockMoves(db, businessId, { ...all, kind: "adjustments" })).rows.map((r) => r.reason)).toEqual([
      "opening_stock",
    ]);
    expect((await listStockMoves(db, businessId, { ...all, warehouseId: store })).rows.map((r) => r.reason)).toEqual([
      "purchase",
    ]);
    expect((await listStockMoves(db, businessId, { ...all, search: "tapal" })).rows.every((r) => r.itemId === tea)).toBe(true);
    expect(await listStockMoves(db, businessId, { ...all, search: "nothing like this" })).toEqual({ rows: [], more: false });
  });

  it("pages without repeating or skipping rows", async () => {
    const first = await listStockMoves(db, businessId, { ...all, limit: 3 });
    const second = await listStockMoves(db, businessId, { ...all, limit: 3, offset: 3 });
    expect(first.more).toBe(true);
    expect(second.more).toBe(false);
    expect(new Set([...first.rows, ...second.rows].map((r) => r.id)).size).toBe(4);
  });

  it("keeps to the period and to the shop", async () => {
    expect((await listStockMoves(db, businessId, { start: 0, end: 1 })).rows).toEqual([]);
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "retail" }))!.id;
    expect((await listStockMoves(db, other, all)).rows).toEqual([]);
  });
});
