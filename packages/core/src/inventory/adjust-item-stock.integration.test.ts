import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { adjustItemStock } from "./adjust-item-stock";
import { getStockLevel } from "./get-stock-level";
import { insertRow } from "../lib/db";
import { undoStockMovement } from "./undo-stock-movement";
import { bulkUpdateItems } from "./bulk-update-items";
import { getItemLedger } from "../reports/get-item-ledger";

describe("adjustItemStock (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let itemId: string;

  beforeEach(async () => {
    db = await createTestDb();
    const business = await insertRow(db, businesses, { name: "Test Shop", businessType: "wholesale" });
    businessId = business!.id;
    const warehouse = await insertRow(db, warehouses, { businessId, name: "Main" });
    warehouseId = warehouse!.id;
    const item = await insertRow(db, items, { businessId, name: "Plate", salePrice: 10000 });
    itemId = item!.id;
  });

  it("'in' increases stock, 'out' decreases it, both as manual_adjustment", async () => {
    const inEntry = await adjustItemStock(
      db,
      { businessId },
      { itemId, warehouseId, direction: "in", reason: "count", qty: 30, date: Date.now() },
    );
    expect(inEntry!.reason).toBe("manual_adjustment");
    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(30);

    await adjustItemStock(
      db,
      { businessId },
      { itemId, warehouseId, direction: "out", reason: "count", qty: 10, date: Date.now() },
    );
    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(20);
  });

  it("keeps why (and a note) on the row, which is its own source document", async () => {
    const entry = await adjustItemStock(
      db,
      { businessId },
      { itemId, warehouseId, direction: "out", reason: "damaged", note: "  Dropped a box  ", qty: 2, date: Date.now() },
    );
    expect(entry).toMatchObject({ adjustmentReason: "damaged", note: "Dropped a box", refType: "adjustment", refId: entry.id });
    const [row] = await getItemLedger(db, { businessId, itemId });
    expect(row).toMatchObject({ adjustmentReason: "damaged", note: "Dropped a box" });
  });

  it("needs a reason that fits the direction", async () => {
    const base = { itemId, warehouseId, qty: 1, date: Date.now() };
    // @ts-expect-error a reason is required
    await expect(adjustItemStock(db, { businessId }, { ...base, direction: "out" })).rejects.toThrow("Choose a reason");
    await expect(adjustItemStock(db, { businessId }, { ...base, direction: "in", reason: "damaged" })).rejects.toThrow(
      "doesn't fit",
    );
    await expect(adjustItemStock(db, { businessId }, { ...base, direction: "out", reason: "found" })).rejects.toThrow(
      "doesn't fit",
    );
    expect(await getStockLevel(db, { businessId, itemId, warehouseId })).toBe(0);
  });

  it("undo repeats the reason (so the books reverse the same account)", async () => {
    const entry = await adjustItemStock(
      db,
      { businessId },
      { itemId, warehouseId, direction: "out", reason: "expired", qty: 3, date: Date.now() },
    );
    const [reversal] = await undoStockMovement(db, { businessId }, [entry.id]);
    expect(reversal).toMatchObject({ refType: "reversal", refId: entry.id, adjustmentReason: "expired", changeQty: 3 });
  });

  it("bulk edit's stock changes are count corrections", async () => {
    await bulkUpdateItems(db, { businessId, warehouseId }, [{ itemId, stockAdjustment: 5 }]);
    const [row] = await getItemLedger(db, { businessId, itemId });
    expect(row).toMatchObject({ reason: "manual_adjustment", refType: "bulk_update", adjustmentReason: "count", changeQty: 5 });
  });

  it("rejects a non-positive quantity", async () => {
    await expect(
      adjustItemStock(db, { businessId }, { itemId, warehouseId, direction: "in", reason: "count", qty: 0, date: Date.now() }),
    ).rejects.toThrow();
  });
});
