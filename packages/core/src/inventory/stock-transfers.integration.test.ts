import { describe, it, expect, beforeEach } from "vitest";
import { and, eq } from "drizzle-orm";
import { businesses, itemPackings, items, stockLedger, units } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { forgetBooks } from "../test-utils/books";
import { insertRow } from "../lib/db";
import { completeOnboarding } from "../onboarding/complete-onboarding";
import { getBusinessContext, type AppContext } from "../onboarding/get-onboarding-status";
import { createDevice } from "../devices/create-device";
import { closeBranch, closeWarehouse, createBranch, createWarehouse } from "../branches/branches";
import { checkBooks, postHistoryToBooks } from "../books/post-history";
import { getTrialBalance } from "../books/trial-balance";
import { getCostPosition } from "../costing/stock-cost";
import { getVoidsAndReturns } from "../books/more-reports";
import { PermissionDeniedError } from "../users/permissions";
import { adjustItemStock } from "./adjust-item-stock";
import { getItemBranches, setItemBranch } from "./item-branches";
import { listItemsWithStock } from "./list-items-with-stock";
import {
  closeTransfer,
  countIncomingTransfers,
  createTransfer,
  getTransfer,
  listTransfers,
  receiveTransfer,
  type TransferContext,
} from "./stock-transfers";

/** Stock transfers (plans/research/branches.md, B3). */
describe("stock transfers (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let lahore: AppContext;
  let karachi: AppContext;
  let plate: string;
  let cup: string;
  const date = Date.UTC(2026, 11, 1);

  beforeEach(async () => {
    db = await createTestDb();
    lahore = (
      await completeOnboarding(db, {
        language: "en",
        businessName: "Crockery House",
        businessType: "general_store",
        owner: { name: "Nawais", pin: "1234" },
      })
    ).context;
    const branch = await createBranch(db, biz(), { name: "Karachi" });
    karachi = (await getBusinessContext(db, biz(), (await createDevice(db, { businessId: biz(), branchId: branch.id })).id))!;
    const item = (name: string, purchasePrice: number) =>
      insertRow(db, items, { businessId: biz(), name, salePrice: purchasePrice * 2, purchasePrice }).then((i) => i.id);
    plate = await item("Dinner plate", 20_000);
    cup = await item("Tea cup", 10_000);
    await stockIn(lahore.warehouseId, plate, 20);
    await stockIn(lahore.warehouseId, cup, 10);
  });

  const biz = () => lahore.business.id;
  const owner = () => ({ businessId: biz(), userName: "Nawais" });
  const stockIn = (warehouseId: string, itemId: string, qty: number) =>
    adjustItemStock(db, { businessId: biz() }, { itemId, warehouseId, direction: "in", reason: "found", qty, date });
  /** Stock each branch can sell from (its places only), and the business's total. */
  const stock = async (itemId: string) => {
    const at = async (ctx: AppContext) =>
      (await listItemsWithStock(db, { businessId: biz(), branchId: ctx.branchId })).find((i) => i.id === itemId)?.currentStock ??
      0;
    return { lahore: await at(lahore), karachi: await at(karachi), total: (await getCostPosition(db, biz(), itemId)).qty };
  };
  const toKarachi = (lines: { itemId: string; qty: number; packingId?: string }[], ctx: TransferContext = owner()) =>
    createTransfer(db, ctx, { fromWarehouseId: lahore.warehouseId, toWarehouseId: karachi.warehouseId, date, lines });
  const balances = async () => Object.fromEntries((await getTrialBalance(db, biz())).map((r) => [r.name, r.balance]));
  const lineOf = (t: Awaited<ReturnType<typeof getTransfer>>, itemId: string) => {
    const { itemId: _id, name: _name, unitName: _u, unitFactor: _f, ...counts } = t.lines.find((l) => l.itemId === itemId)!;
    return counts;
  };

  it("inside one branch the stock moves at once; taking it back cancels it, only once", async () => {
    const godown = await createWarehouse(db, biz(), { name: "Godown", branchId: lahore.branchId! });
    const t = await createTransfer(db, owner(), {
      fromWarehouseId: lahore.warehouseId,
      toWarehouseId: godown.id,
      date,
      note: "For the sale",
      lines: [{ itemId: plate, qty: 5 }],
    });
    expect(t).toMatchObject({ number: "TR-A-000001", status: "received", closedAt: date, sentByName: "Nawais" });
    const view = await getTransfer(db, biz(), t.id);
    expect(view).toMatchObject({ betweenBranches: false, fromName: "Shop", toName: "Godown", fromBranchName: "Main Branch" });
    expect(lineOf(view, plate)).toEqual({ sent: 5, received: 5, broken: 0, returned: 0, lost: 0, onTheWay: 0 });
    // Still Lahore's stock: nothing changes for the branch or the business.
    expect(await stock(plate)).toEqual({ lahore: 20, karachi: 0, total: 20 });

    await expect(closeTransfer(db, owner(), { id: t.id, date, mode: "lost" })).rejects.toThrow("can only be taken back");
    const back = await closeTransfer(db, owner(), { id: t.id, date, mode: "return", why: { reason: "mistake" } });
    expect(back.status).toBe("cancelled");
    expect(lineOf(back, plate)).toMatchObject({ received: 0, returned: 5 });
    await expect(closeTransfer(db, owner(), { id: t.id, date, mode: "return", why: { reason: "mistake" } })).rejects.toThrow(
      "already been taken back",
    );
    // Taking back asks why, and the owner's report shows it.
    await expect(closeTransfer(db, owner(), { id: t.id, date, mode: "return" })).rejects.toThrow("Say why");
    const taken = await getVoidsAndReturns(db, biz(), { start: 0, end: Date.now() + 86_400_000 });
    expect(taken.map((r) => [r.kind, r.number, r.why, r.amount])).toEqual([
      ["transferTakenBack", "TR-A-000001", { reason: "mistake", note: null }, null],
    ]);
  });

  it("between branches it is on the way (the business's, neither branch's) until received, bit by bit, broken ones written off", async () => {
    const t = await toKarachi([
      { itemId: plate, qty: 10 },
      { itemId: cup, qty: 4 },
    ]);
    expect(t.status).toBe("in_transit");
    expect(await stock(plate)).toEqual({ lahore: 10, karachi: 0, total: 20 });
    expect(await countIncomingTransfers(db, biz(), karachi.branchId)).toBe(1);
    expect(await countIncomingTransfers(db, biz(), lahore.branchId)).toBe(0);
    const before = await balances();

    const part = await receiveTransfer(db, owner(), {
      id: t.id,
      date,
      lines: [
        { itemId: plate, received: 6, broken: 1 },
        { itemId: cup, received: 4, broken: 0 },
      ],
    });
    expect(part.status).toBe("in_transit");
    expect(lineOf(part, plate)).toEqual({ sent: 10, received: 6, broken: 1, returned: 0, lost: 0, onTheWay: 3 });
    expect(await stock(plate)).toEqual({ lahore: 10, karachi: 6, total: 19 });
    // The broken plate (Rs 200 at cost) is a loss in the books.
    expect((await balances())["Stock lost or damaged"]).toBe((before["Stock lost or damaged"] ?? 0) + 20_000);
    expect((await listTransfers(db, biz(), {})).rows[0]).toMatchObject({ partlyReceived: true, items: 2, qty: 14 });

    await expect(
      receiveTransfer(db, owner(), { id: t.id, date, lines: [{ itemId: plate, received: 4, broken: 0 }] }),
    ).rejects.toThrow("Dinner plate: only 3 still on the way, you entered 4.");
    await expect(
      receiveTransfer(db, owner(), { id: t.id, date, lines: [{ itemId: plate, received: 0, broken: 0 }] }),
    ).rejects.toThrow("Enter what arrived");
    const twice = { itemId: plate, received: 2, broken: 0 };
    await expect(receiveTransfer(db, owner(), { id: t.id, date, lines: [twice, twice] })).rejects.toThrow("received once");

    const done = await receiveTransfer(db, owner(), {
      id: t.id,
      date: date + 1,
      lines: [{ itemId: plate, received: 3, broken: 0 }],
    });
    expect(done).toMatchObject({ status: "received", closedAt: date + 1 });
    expect(await stock(plate)).toEqual({ lahore: 10, karachi: 9, total: 19 });
    await expect(
      receiveTransfer(db, owner(), { id: t.id, date, lines: [{ itemId: plate, received: 1, broken: 0 }] }),
    ).rejects.toThrow("nothing left to receive");
    await expect(closeTransfer(db, owner(), { id: t.id, date, mode: "return", why: { reason: "mistake" } })).rejects.toThrow(
      "nothing left to close",
    );
    expect(await countIncomingTransfers(db, biz(), karachi.branchId)).toBe(0);
  });

  it("moves parts of a Kg item, and counts what is on the way exactly (plans/research/selling-in-parts.md)", async () => {
    const kg = await insertRow(db, units, { businessId: biz(), name: "Kg", decimals: 3 });
    const sugar = await insertRow(db, items, {
      businessId: biz(),
      name: "Sugar",
      salePrice: 300,
      purchasePrice: 250,
      unitId: kg.id,
    }).then((i) => i.id);
    await stockIn(lahore.warehouseId, sugar, 2.5);
    const t = await toKarachi([{ itemId: sugar, qty: 0.75 }]);
    await receiveTransfer(db, owner(), { id: t.id, date, lines: [{ itemId: sugar, received: 0.1, broken: 0.2 }] });
    await expect(
      receiveTransfer(db, owner(), { id: t.id, date, lines: [{ itemId: sugar, received: 0.5, broken: 0 }] }),
    ).rejects.toThrow("Sugar: only 0.45 still on the way, you entered 0.5.");
    const done = await receiveTransfer(db, owner(), { id: t.id, date, lines: [{ itemId: sugar, received: 0.45, broken: 0 }] });
    expect(done).toMatchObject({ status: "received" });
    expect(await stock(sugar)).toEqual({ lahore: 1.75, karachi: 0.55, total: 2.3 });
    await expect(toKarachi([{ itemId: cup, qty: 0.5 }])).rejects.toThrow("sells in whole numbers");
  });

  it("what never arrives is sent back, or written off as lost (cancelled when nothing arrived)", async () => {
    const partly = await toKarachi([{ itemId: plate, qty: 10 }]);
    await receiveTransfer(db, owner(), { id: partly.id, date, lines: [{ itemId: plate, received: 4, broken: 0 }] });
    const returned = await closeTransfer(db, owner(), {
      id: partly.id,
      date,
      mode: "return",
      note: "Wrong size",
      why: { reason: "mistake" },
    });
    expect(returned.status).toBe("received");
    expect(lineOf(returned, plate)).toEqual({ sent: 10, received: 4, broken: 0, returned: 6, lost: 0, onTheWay: 0 });
    expect(await stock(plate)).toEqual({ lahore: 16, karachi: 4, total: 20 });

    const before = await balances();
    const gone = await toKarachi([{ itemId: cup, qty: 3 }]);
    const lost = await closeTransfer(db, owner(), { id: gone.id, date, mode: "lost" });
    expect(lost.status).toBe("cancelled");
    expect(lineOf(lost, cup)).toMatchObject({ lost: 3, onTheWay: 0 });
    expect(await stock(cup)).toEqual({ lahore: 7, karachi: 0, total: 7 });
    expect((await balances())["Stock lost or damaged"]).toBe((before["Stock lost or damaged"] ?? 0) + 30_000);
  });

  it("the books built later from history match the live books (write-offs included)", async () => {
    const t = await toKarachi([{ itemId: plate, qty: 5 }]);
    await receiveTransfer(db, owner(), { id: t.id, date, lines: [{ itemId: plate, received: 3, broken: 1 }] });
    await closeTransfer(db, owner(), { id: t.id, date, mode: "lost" });
    expect(await checkBooks(db, biz())).toEqual([]);
    const live = await balances();
    await forgetBooks(db);
    expect((await postHistoryToBooks(db, biz())).leftover).toEqual([]);
    expect(await balances()).toEqual(live);
  });

  it("refuses bad transfers, changing nothing", async () => {
    const service = (await insertRow(db, items, { businessId: biz(), name: "Gift wrap", salePrice: 100, isService: true })).id;
    const same = {
      fromWarehouseId: lahore.warehouseId,
      toWarehouseId: lahore.warehouseId,
      date,
      lines: [{ itemId: plate, qty: 1 }],
    };
    await expect(createTransfer(db, owner(), same)).rejects.toThrow("Choose two different places");
    await expect(
      toKarachi([
        { itemId: plate, qty: 1 },
        { itemId: plate, qty: 2 },
      ]),
    ).rejects.toThrow("Each item can be on the transfer once");
    await expect(toKarachi([{ itemId: service, qty: 1 }])).rejects.toThrow("Gift wrap is a service");
    await expect(toKarachi([])).rejects.toThrow("Add at least one item");
    const godown = await createWarehouse(db, biz(), { name: "Old godown", branchId: karachi.branchId! });
    await closeWarehouse(db, biz(), { id: godown.id, closed: true });
    await expect(createTransfer(db, owner(), { ...same, toWarehouseId: godown.id })).rejects.toThrow("Old godown is closed");

    // "Stop sale below zero" also stops sending stock that isn't there.
    await db.update(businesses).set({ stopSaleBelowZero: true }).where(eq(businesses.id, biz()));
    await expect(toKarachi([{ itemId: plate, qty: 21 }])).rejects.toThrow(
      "Dinner plate: only 20 in stock at Shop, this transfer moves 21.",
    );
    expect((await listTransfers(db, biz(), {})).rows).toEqual([]);
    expect(await stock(plate)).toEqual({ lahore: 20, karachi: 0, total: 20 });
  });

  it("branch staff send only from their branch and receive only into it", async () => {
    const atKarachi = { ...owner(), userBranchId: karachi.branchId };
    await expect(toKarachi([{ itemId: plate, qty: 1 }], atKarachi)).rejects.toThrow(PermissionDeniedError);
    const t = await toKarachi([{ itemId: plate, qty: 2 }], { ...owner(), userBranchId: lahore.branchId });
    const receive = { id: t.id, date, lines: [{ itemId: plate, received: 2, broken: 0 }] };
    await expect(receiveTransfer(db, { ...owner(), userBranchId: lahore.branchId }, receive)).rejects.toThrow(
      PermissionDeniedError,
    );
    expect((await receiveTransfer(db, atKarachi, receive)).status).toBe("received");
  });

  it("receiving switches the item on at a branch that didn't sell it; packs are kept on the line", async () => {
    await setItemBranch(db, biz(), { itemId: cup, branchId: karachi.branchId!, sold: false });
    expect((await getItemBranches(db, biz(), cup))!.branches.find((b) => b.branchId === karachi.branchId)?.sold).toBe(false);
    const unit = await insertRow(db, units, { businessId: biz(), name: "Dozen" });
    const dozen = await insertRow(db, itemPackings, { businessId: biz(), itemId: cup, unitId: unit.id, factor: 12 });
    await stockIn(lahore.warehouseId, cup, 14);
    const t = await toKarachi([{ itemId: cup, qty: 24, packingId: dozen.id }]);
    expect((await getTransfer(db, biz(), t.id)).lines[0]).toMatchObject({ unitName: "Dozen", unitFactor: 12, sent: 24 });
    await receiveTransfer(db, owner(), { id: t.id, date, lines: [{ itemId: cup, received: 24, broken: 0 }] });
    expect((await getItemBranches(db, biz(), cup))!.branches.find((b) => b.branchId === karachi.branchId)?.sold).toBe(true);
  });

  it("a place or branch with a transfer on its way can't be closed", async () => {
    const godown = await createWarehouse(db, biz(), { name: "Godown", branchId: karachi.branchId! });
    const t = await createTransfer(db, owner(), {
      fromWarehouseId: lahore.warehouseId,
      toWarehouseId: godown.id,
      date,
      lines: [{ itemId: plate, qty: 1 }],
    });
    await expect(closeWarehouse(db, biz(), { id: godown.id, closed: true })).rejects.toThrow(
      `${t.number} is still on its way. Receive it or close it first.`,
    );
    await closeTransfer(db, owner(), { id: t.id, date, mode: "return", why: { reason: "mistake" } });
    await closeWarehouse(db, biz(), { id: godown.id, closed: true });
    expect(await closeBranch(db, biz(), { id: karachi.branchId!, closed: true }).catch((e: Error) => e.message)).not.toMatch(
      "on its way",
    );
  });

  it("lists by what's on the way, to or from a branch, and finds by number or item", async () => {
    const first = await toKarachi([{ itemId: plate, qty: 1 }]);
    await receiveTransfer(db, owner(), { id: first.id, date, lines: [{ itemId: plate, received: 1, broken: 0 }] });
    await stockIn(karachi.warehouseId, cup, 5);
    const second = await createTransfer(db, owner(), {
      fromWarehouseId: karachi.warehouseId,
      toWarehouseId: lahore.warehouseId,
      date: date + 1,
      lines: [{ itemId: cup, qty: 2 }],
    });
    const numbers = async (input: Parameters<typeof listTransfers>[2]) =>
      (await listTransfers(db, biz(), input)).rows.map((r) => r.number);
    expect(await numbers({})).toEqual([second.number, first.number]);
    expect(await numbers({ view: "in_transit" })).toEqual([second.number]);
    expect(await numbers({ view: "incoming", branchId: karachi.branchId! })).toEqual([first.number]);
    expect(await numbers({ view: "outgoing", branchId: karachi.branchId! })).toEqual([second.number]);
    expect(await numbers({ search: "tea" })).toEqual([second.number]);
    expect(await numbers({ search: first.number.toLowerCase() })).toEqual([first.number]);
    expect((await listTransfers(db, biz(), {})).rows[0]).toMatchObject({
      fromName: "Shop",
      fromBranchName: "Karachi",
      toBranchName: "Main Branch",
      partlyReceived: false,
    });
    const rows = await db
      .select()
      .from(stockLedger)
      .where(and(eq(stockLedger.refType, "stock_transfer"), eq(stockLedger.refId, second.id)));
    expect(rows.every((r) => r.valueDelta === 0)).toBe(true);
  });
});
