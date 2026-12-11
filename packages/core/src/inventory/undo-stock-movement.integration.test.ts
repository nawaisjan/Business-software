import { describe, it, expect, beforeEach } from "vitest";
import { and, eq } from "drizzle-orm";
import { businesses, warehouses, items, stockLedger } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { adjustItemStock } from "./adjust-item-stock";
import { createTransfer } from "./stock-transfers";
import { undoStockMovement } from "./undo-stock-movement";
import { createSale } from "../invoice/create-sale";
import { getCostPosition } from "../costing/stock-cost";
import { getItemStockByWarehouse } from "./get-item-stock-by-warehouse";
import { insertRow } from "../lib/db";

describe("undoStockMovement (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let main: string;
  let godown: string;
  let itemId: string;
  const now = Date.now();

  beforeEach(async () => {
    db = await createTestDb();
    const business = await insertRow(db, businesses, { name: "Shop", businessType: "retail" });
    businessId = business!.id;
    main = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    godown = (await insertRow(db, warehouses, { businessId, name: "Godown" }))!.id;
    itemId = (await insertRow(db, items, { businessId, name: "Cup", salePrice: 20000, purchasePrice: 10000 }))!.id;
    await adjustItemStock(
      db,
      { businessId },
      { itemId, warehouseId: main, direction: "in", reason: "count", qty: 10, date: now },
    );
  });

  it("reverses a stock in/out with linked reversal rows and restores the value exactly", async () => {
    const before = await getCostPosition(db, businessId, itemId);
    const entry = await adjustItemStock(
      db,
      { businessId },
      { itemId, warehouseId: main, direction: "out", reason: "count", qty: 3, date: now },
    );
    const [reversal] = await undoStockMovement(db, { businessId }, [entry!.id]);
    expect(reversal).toMatchObject({ refType: "reversal", refId: entry!.id, changeQty: 3, valueDelta: -entry!.valueDelta });
    expect(await getCostPosition(db, businessId, itemId)).toEqual(before);
  });

  it("refuses a transfer's rows: it is taken back on the transfer, changing nothing", async () => {
    const transfer = await createTransfer(
      db,
      { businessId },
      { fromWarehouseId: main, toWarehouseId: godown, date: now, lines: [{ itemId, qty: 4 }] },
    );
    const rows = await db
      .select({ id: stockLedger.id })
      .from(stockLedger)
      .where(and(eq(stockLedger.refType, "stock_transfer"), eq(stockLedger.refId, transfer.id)));
    await expect(
      undoStockMovement(
        db,
        { businessId },
        rows.map((r) => r.id),
      ),
    ).rejects.toThrow("Open the transfer to take it back");
    const byWarehouse = await getItemStockByWarehouse(db, { businessId, itemId });
    expect(byWarehouse.find((w) => w.warehouseId === godown)?.stock).toBe(4);
  });

  it("refuses a second undo, sales, other businesses and unknown ids — changing nothing", async () => {
    const entry = await adjustItemStock(
      db,
      { businessId },
      { itemId, warehouseId: main, direction: "in", reason: "count", qty: 2, date: now },
    );
    await undoStockMovement(db, { businessId }, [entry!.id]);
    const count = async () => (await db.select().from(stockLedger)).length;
    const rows = await count();

    await expect(undoStockMovement(db, { businessId }, [entry!.id])).rejects.toThrow("already been undone");

    const sale = await createSale(
      db,
      { businessId, warehouseId: main, amountReceived: 0 },
      { partyId: null, date: now, channel: "invoice", items: [{ itemId, qty: 1, unitPrice: 0 }] },
    );
    const saleRow = (await db.select().from(stockLedger).where(eq(stockLedger.refId, sale.id)))[0]!;
    await expect(undoStockMovement(db, { businessId }, [saleRow.id])).rejects.toThrow("Only stock in/out and transfers");

    const other = (await insertRow(db, businesses, { name: "Other", businessType: "retail" }))!.id;
    await expect(undoStockMovement(db, { businessId: other }, [entry!.id])).rejects.toThrow("not found");
    await expect(undoStockMovement(db, { businessId }, ["nope"])).rejects.toThrow("not found");
    await expect(undoStockMovement(db, { businessId }, [])).rejects.toThrow("Nothing to undo");
    expect(await count()).toBe(rows + 1); // only the sale's own row was added
  });
});
