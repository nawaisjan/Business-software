import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, warehouses, items, parties, stockLedger } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { fixedId } from "../lib/fixed-id";
import { createPurchase } from "../invoice/create-purchase";
import { voidPurchase } from "../invoice/void-purchase";
import { createItem } from "./create-item";
import { updateItem } from "./update-item";
import { adjustItemStock } from "./adjust-item-stock";
import { undoStockMovement } from "./undo-stock-movement";
import { getStockLevel } from "./get-stock-level";
import { listItemBatches, updateBatch } from "./batches";
import { updateStockSettings } from "../settings/update-business-profile";

const AUG_2027 = Date.UTC(2027, 7, 31);
const MAR_2027 = Date.UTC(2027, 2, 31);

describe("batches and expiry (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let supplierId: string;
  let panadolId: string;

  const buy = (lines: { itemId: string; qty: number; batch?: { batchNo: string; expiresOn?: number | null } | null }[]) =>
    createPurchase(
      db,
      { businessId, warehouseId },
      { partyId: supplierId, date: Date.now(), items: lines.map((l) => ({ ...l, unitCost: 10 })) },
    );
  const batchesOf = (itemId: string) => listItemBatches(db, { businessId, itemId });

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shifa Pharmacy", businessType: "retail", trackBatches: true }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    supplierId = (await insertRow(db, parties, { businessId, name: "Distributor", type: "supplier" }))!.id;
    panadolId = (await insertRow(db, items, { businessId, name: "Panadol 500mg", salePrice: 6000, hasBatch: true }))!.id;
  });

  it("a purchase keeps each line's batch and expiry, on the bill line and its stock", async () => {
    await buy([
      { itemId: panadolId, qty: 10, batch: { batchNo: "PN2411", expiresOn: AUG_2027 } },
      { itemId: panadolId, qty: 4, batch: { batchNo: "PN2302", expiresOn: MAR_2027 } },
    ]);
    const { batches, noBatchQty, needsBatch } = await batchesOf(panadolId);
    expect(needsBatch).toBe(true);
    // Earliest expiry first: the one to sell first.
    expect(batches.map((b) => [b.batchNo, b.expiresOn, b.qty])).toEqual([
      ["PN2302", MAR_2027, 4],
      ["PN2411", AUG_2027, 10],
    ]);
    expect(noBatchQty).toBe(0);
    expect(await getStockLevel(db, { businessId, itemId: panadolId, warehouseId })).toBe(14);
  });

  it("needs the batch number for a batch item, and names the item", async () => {
    await expect(buy([{ itemId: panadolId, qty: 1 }])).rejects.toThrow("Type the batch number for Panadol 500mg.");
    await expect(buy([{ itemId: panadolId, qty: 1, batch: { batchNo: "   " } }])).rejects.toThrow("Type the batch number");
    // Nothing was saved.
    expect(await getStockLevel(db, { businessId, itemId: panadolId, warehouseId })).toBe(0);
  });

  it("the same number (any case, spaces trimmed) and expiry is one batch; another expiry is another", async () => {
    await buy([{ itemId: panadolId, qty: 2, batch: { batchNo: "pn2411", expiresOn: AUG_2027 } }]);
    await buy([{ itemId: panadolId, qty: 3, batch: { batchNo: " PN2411 ", expiresOn: AUG_2027 } }]);
    await buy([{ itemId: panadolId, qty: 1, batch: { batchNo: "PN2411", expiresOn: MAR_2027 } }]);
    const { batches } = await batchesOf(panadolId);
    expect(batches.map((b) => [b.expiresOn, b.qty])).toEqual([
      [MAR_2027, 1],
      [AUG_2027, 5],
    ]);
  });

  it("a new batch gets an id fixed from item, number (any case) and expiry, the same on every till", async () => {
    await buy([{ itemId: panadolId, qty: 2, batch: { batchNo: "pn2411", expiresOn: AUG_2027 } }]);
    const [batch] = (await batchesOf(panadolId)).batches;
    // Another till entering it offline works out the same id, so sync keeps one row (sync.e2e.test.ts checks that end to end).
    expect(batch!.id).toBe(fixedId("batch", businessId, `${panadolId}:PN2411:${AUG_2027}`));
  });

  it("items without batches, and shops that don't track them, work as before", async () => {
    const soapId = (await insertRow(db, items, { businessId, name: "Soap", salePrice: 100 }))!.id;
    await buy([{ itemId: soapId, qty: 5, batch: { batchNo: "IGNORED" } }]);
    expect((await batchesOf(soapId)).batches).toEqual([]);

    await updateStockSettings(db, businessId, { trackBatches: false });
    await buy([{ itemId: panadolId, qty: 3 }]);
    expect(await batchesOf(panadolId)).toEqual({ needsBatch: false, batches: [], noBatchQty: 3 });
    const rows = await db.select().from(stockLedger).where(eq(stockLedger.itemId, panadolId));
    expect(rows.every((r) => r.batchId === null)).toBe(true);
  });

  it("stock bought before batches is its 'No batch' stock", async () => {
    await updateStockSettings(db, businessId, { trackBatches: false });
    await buy([{ itemId: panadolId, qty: 7 }]);
    await updateStockSettings(db, businessId, { trackBatches: true });
    await buy([{ itemId: panadolId, qty: 2, batch: { batchNo: "PN1", expiresOn: AUG_2027 } }]);
    const { batches, noBatchQty } = await batchesOf(panadolId);
    expect(noBatchQty).toBe(7);
    expect(batches.map((b) => b.qty)).toEqual([2]);
  });

  it("deleting a purchase takes the stock back out of its batch", async () => {
    const purchase = await buy([{ itemId: panadolId, qty: 6, batch: { batchNo: "PN2411", expiresOn: AUG_2027 } }]);
    await voidPurchase(db, { businessId }, purchase.id, { reason: "mistake" });
    const { batches, noBatchQty } = await batchesOf(panadolId);
    expect(batches.map((b) => b.qty)).toEqual([0]);
    expect(noBatchQty).toBe(0);
  });

  it("opening stock of a new batch item goes into its batch", async () => {
    const item = await createItem(
      db,
      { businessId, warehouseId },
      {
        name: "Brufen 400",
        salePrice: 50,
        hasBatch: true,
        openingStock: 20,
        openingBatch: { batchNo: "BR77", expiresOn: MAR_2027 },
      },
    );
    expect(item.hasBatch).toBe(true);
    expect((await batchesOf(item.id)).batches.map((b) => [b.batchNo, b.qty])).toEqual([["BR77", 20]]);
    await expect(
      createItem(db, { businessId, warehouseId }, { name: "Flagyl", salePrice: 50, hasBatch: true, openingStock: 5 }),
    ).rejects.toThrow("Type the batch number for Flagyl.");
  });

  it("a service can't have batches, and 'Has batch' can be switched on and off", async () => {
    const service = await createItem(
      db,
      { businessId, warehouseId },
      { name: "BP check", salePrice: 100, openingStock: 0, isService: true, hasBatch: true },
    );
    expect(service.hasBatch).toBe(false);
    const plain = await createItem(db, { businessId, warehouseId }, { name: "Cough syrup", salePrice: 100, openingStock: 0 });
    expect(plain.hasBatch).toBe(false);
    const on = await updateItem(db, { businessId }, plain.id, { name: "Cough syrup", salePrice: 100, hasBatch: true });
    expect(on.hasBatch).toBe(true);
    // Saving the item without saying keeps it.
    const kept = await updateItem(db, { businessId }, plain.id, { name: "Cough syrup", salePrice: 120 });
    expect(kept.hasBatch).toBe(true);
  });

  it("stock in takes a batch; stock out must choose one (or the 'No batch' stock)", async () => {
    const base = { itemId: panadolId, warehouseId, date: Date.now() };
    await expect(adjustItemStock(db, { businessId }, { ...base, direction: "in", reason: "found", qty: 3 })).rejects.toThrow(
      "Type the batch number for Panadol 500mg.",
    );
    await adjustItemStock(
      db,
      { businessId },
      { ...base, direction: "in", reason: "found", qty: 3, batch: { batchNo: "PN9", expiresOn: AUG_2027 } },
    );
    const [batch] = (await batchesOf(panadolId)).batches;

    await expect(adjustItemStock(db, { businessId }, { ...base, direction: "out", reason: "damaged", qty: 1 })).rejects.toThrow(
      "Choose the batch for Panadol 500mg.",
    );
    const out = await adjustItemStock(
      db,
      { businessId },
      { ...base, direction: "out", reason: "damaged", qty: 1, batchId: batch!.id },
    );
    expect((await batchesOf(panadolId)).batches[0]!.qty).toBe(2);

    // Undo puts it back into the same batch.
    await undoStockMovement(db, { businessId }, [out.id]);
    expect((await batchesOf(panadolId)).batches[0]!.qty).toBe(3);

    // Another item's batch is refused.
    const otherId = (await insertRow(db, items, { businessId, name: "Brufen", salePrice: 10, hasBatch: true }))!.id;
    await expect(
      adjustItemStock(
        db,
        { businessId },
        { ...base, itemId: otherId, direction: "out", reason: "damaged", qty: 1, batchId: batch!.id },
      ),
    ).rejects.toThrow("This batch wasn't found.");

    // null is the stock without a batch.
    await adjustItemStock(db, { businessId }, { ...base, direction: "out", reason: "damaged", qty: 1, batchId: null });
    expect((await batchesOf(panadolId)).noBatchQty).toBe(-1);
  });

  it("a wrongly typed batch can be fixed, and selling it stopped and allowed again", async () => {
    await buy([{ itemId: panadolId, qty: 4, batch: { batchNo: "PN241", expiresOn: MAR_2027 } }]);
    const [batch] = (await batchesOf(panadolId)).batches;
    const { after } = await updateBatch(db, businessId, {
      batchId: batch!.id,
      batchNo: "PN2411",
      expiresOn: AUG_2027,
      stopped: true,
    });
    expect(after).toMatchObject({ batchNo: "PN2411", expiresOn: AUG_2027 });
    const stoppedAt = after.stoppedAt;
    expect(stoppedAt).toBeTypeOf("number");
    // Saving again keeps the first stop time.
    const again = await updateBatch(db, businessId, {
      batchId: batch!.id,
      batchNo: "PN2411",
      expiresOn: AUG_2027,
      stopped: true,
    });
    expect(again.after.stoppedAt).toBe(stoppedAt);
    const allowed = await updateBatch(db, businessId, {
      batchId: batch!.id,
      batchNo: "PN2411",
      expiresOn: AUG_2027,
      stopped: false,
    });
    expect(allowed.after.stoppedAt).toBeNull();
    // The stock stays with it.
    expect((await batchesOf(panadolId)).batches.map((b) => [b.batchNo, b.qty])).toEqual([["PN2411", 4]]);

    // A purchase with the old number and expiry is a new batch now.
    await buy([{ itemId: panadolId, qty: 1, batch: { batchNo: "PN241", expiresOn: MAR_2027 } }]);
    expect((await batchesOf(panadolId)).batches.map((b) => b.batchNo)).toEqual(["PN241", "PN2411"]);
  });

  it("another shop's batch is never found or changed", async () => {
    await buy([{ itemId: panadolId, qty: 1, batch: { batchNo: "PN1" } }]);
    const [batch] = (await batchesOf(panadolId)).batches;
    const otherShop = (await insertRow(db, businesses, { name: "Other", businessType: "retail" }))!.id;
    await expect(updateBatch(db, otherShop, { batchId: batch!.id, batchNo: "X", stopped: false })).rejects.toThrow(
      "This batch wasn't found.",
    );
  });

  it("the stock settings change only the switches sent", async () => {
    const turned = await updateStockSettings(db, businessId, { stopSaleBelowZero: true });
    expect(turned).toMatchObject({ stopSaleBelowZero: true, trackBatches: true });
    expect(await updateStockSettings(db, businessId, { trackBatches: false })).toMatchObject({
      stopSaleBelowZero: true,
      trackBatches: false,
    });
    await expect(updateStockSettings(db, businessId, {})).rejects.toThrow("Nothing to change.");
  });
});
