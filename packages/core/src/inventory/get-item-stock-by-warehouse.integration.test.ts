import { describe, it, expect, beforeEach } from "vitest";
import { branches, businesses, warehouses, items } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { getItemStockByWarehouse } from "./get-item-stock-by-warehouse";
import { recordStockChange } from "./record-stock-change";
import { insertRow } from "../lib/db";

describe("getItemStockByWarehouse (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseA: string;
  let warehouseB: string;
  let itemId: string;
  let otherItemId: string;

  beforeEach(async () => {
    db = await createTestDb();
    const business = await insertRow(db, businesses, { name: "Test Shop", businessType: "wholesale" });
    businessId = business!.id;
    const wa = await insertRow(db, warehouses, { businessId, name: "Warehouse A" });
    warehouseA = wa!.id;
    const wb = await insertRow(db, warehouses, { businessId, name: "Warehouse B" });
    warehouseB = wb!.id;
    const item = await insertRow(db, items, { businessId, name: "Plate", salePrice: 10000 });
    itemId = item!.id;
    const otherItem = await insertRow(db, items, { businessId, name: "Cup", salePrice: 5000 });
    otherItemId = otherItem!.id;
  });

  it("lists every warehouse with this item's stock in each, 0 where none has moved", async () => {
    await recordStockChange(db, { businessId, warehouseId: warehouseA, itemId, changeQty: 40, reason: "opening_stock" });
    // A different item's stock in warehouse B must not leak into this item's numbers.
    await recordStockChange(db, {
      businessId,
      warehouseId: warehouseB,
      itemId: otherItemId,
      changeQty: 99,
      reason: "opening_stock",
    });

    const rows = await getItemStockByWarehouse(db, { businessId, itemId });
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.warehouseId === warehouseA)?.stock).toBe(40);
    expect(rows.find((r) => r.warehouseId === warehouseB)?.stock).toBe(0);
  });

  it("goes branch by branch, each branch's shop first, with the branch's name; closed places are left out", async () => {
    const lahore = await insertRow(db, branches, { businessId, name: "Lahore", createdAt: 1 });
    const karachi = await insertRow(db, branches, { businessId, name: "Karachi", createdAt: 2 });
    const place = (name: string, branchId: string, kind: "shop" | "godown", archivedAt: number | null = null) =>
      insertRow(db, warehouses, { businessId, name, branchId, kind, archivedAt });
    await place("Karachi godown", karachi.id, "godown");
    await place("Shop", karachi.id, "shop");
    await place("Old godown", lahore.id, "godown", Date.now());
    await place("Shop", lahore.id, "shop");
    const rows = await getItemStockByWarehouse(db, { businessId, itemId });
    expect(rows.map((r) => `${r.branchName ?? "-"}: ${r.warehouseName}`)).toEqual([
      // (Places without a branch only exist in old test data; the backfill gave every place one.)
      "-: Warehouse A",
      "-: Warehouse B",
      "Lahore: Shop",
      "Karachi: Shop",
      "Karachi: Karachi godown",
    ]);
  });
});
