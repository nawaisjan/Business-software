import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { items, journalEntries } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow } from "../lib/db";
import { completeOnboarding } from "../onboarding/complete-onboarding";
import { getBusinessContext, type AppContext } from "../onboarding/get-onboarding-status";
import { createDevice } from "../devices/create-device";
import { createBranch } from "../branches/branches";
import { createSale } from "../invoice/create-sale";
import { voidSale } from "../invoice/void-sale";
import { replaceSale } from "../invoice/replace-sale";
import { createExpense } from "../expenses/expenses";
import { adjustItemStock } from "../inventory/adjust-item-stock";
import { closeTransfer, createTransfer, receiveTransfer } from "../inventory/stock-transfers";
import { listItemsWithStock } from "../inventory/list-items-with-stock";
import { setItemBranch } from "../inventory/item-branches";
import { getHomeOverview } from "../dashboard/get-home-overview";
import { getDashboardSummary } from "../dashboard/get-dashboard-summary";
import { createSaleReturn } from "../returns/create-sale-return";
import { getProfitAndLoss } from "./statements";

/** Books per branch (plans/research/branches.md, B4): every entry knows its branch. */
describe("books per branch (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let lahore: AppContext;
  let karachi: AppContext;
  let plate: string;
  const day = Date.UTC(2026, 11, 1);
  // Wide enough to take in a void dated today.
  const period = { start: day - 86_400_000, end: Date.now() + 86_400_000 };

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
    plate = (await insertRow(db, items, { businessId: biz(), name: "Dinner plate", salePrice: 50_000, purchasePrice: 20_000 }))
      .id;
    for (const ctx of [lahore, karachi])
      await adjustItemStock(
        db,
        { businessId: biz() },
        { itemId: plate, warehouseId: ctx.warehouseId, direction: "in", reason: "found", qty: 10, date: day },
      );
  });

  const biz = () => lahore.business.id;
  const sell = (ctx: AppContext, qty: number) =>
    createSale(
      db,
      {
        businessId: biz(),
        branchId: ctx.branchId,
        warehouseId: ctx.warehouseId,
        amountReceived: qty * 500,
        receivingAccountId: ctx.cashAccountId,
      },
      { partyId: null, date: day, channel: "pos", items: [{ itemId: plate, qty, unitPrice: 500 }] },
    );
  const pl = async (branchId?: string) => {
    const r = await getProfitAndLoss(db, biz(), [period], branchId);
    return { sales: r.sales.totals[0], cogs: r.cogs.totals[0], costs: r.costs.totals[0], profit: r.profit[0] };
  };

  it("each sale, expense and stock loss counts for its own branch; a void undoes it there", async () => {
    await sell(lahore, 2);
    const karachiSale = await sell(karachi, 1);
    await createExpense(
      db,
      { businessId: biz(), branchId: karachi.branchId },
      { amount: 100, category: "Rent", accountId: karachi.cashAccountId, date: day },
    );
    await adjustItemStock(
      db,
      { businessId: biz() },
      { itemId: plate, warehouseId: karachi.warehouseId, direction: "out", reason: "damaged", qty: 1, date: day },
    );

    // Each branch's 10 plates came in as "found": Rs 2,000 of other income each.
    expect(await pl(lahore.branchId)).toEqual({ sales: 100_000, cogs: 40_000, costs: 0, profit: 260_000 });
    // Karachi: Rs 500 sale − Rs 200 cost − Rs 100 rent − Rs 200 broken plate + Rs 2,000 found.
    expect(await pl(karachi.branchId)).toEqual({ sales: 50_000, cogs: 20_000, costs: 30_000, profit: 200_000 });
    expect(await pl()).toEqual({ sales: 150_000, cogs: 60_000, costs: 30_000, profit: 460_000 });

    await voidSale(db, { businessId: biz() }, karachiSale.id);
    expect((await pl(karachi.branchId)).sales).toBe(0);
    expect((await pl(lahore.branchId)).sales).toBe(100_000);
    const mirrors = await db.select().from(journalEntries).where(eq(journalEntries.refType, "reversal"));
    expect(mirrors.map((e) => e.branchId)).toEqual([karachi.branchId]);
  });

  it("stock lost on a transfer is the sending branch's loss", async () => {
    const t = await createTransfer(
      db,
      { businessId: biz() },
      {
        fromWarehouseId: lahore.warehouseId,
        toWarehouseId: karachi.warehouseId,
        date: day,
        lines: [{ itemId: plate, qty: 2 }],
      },
    );
    await closeTransfer(db, { businessId: biz() }, { id: t.id, date: day, mode: "lost" });
    expect((await pl(lahore.branchId)).costs).toBe(40_000);
    expect((await pl(karachi.branchId)).costs).toBe(0);
  });

  it("Items for one branch: its own count at the one average cost, its own price, and a 'varies' flag", async () => {
    const t = await createTransfer(
      db,
      { businessId: biz() },
      {
        fromWarehouseId: lahore.warehouseId,
        toWarehouseId: karachi.warehouseId,
        date: day,
        lines: [{ itemId: plate, qty: 4 }],
      },
    );
    await receiveTransfer(db, { businessId: biz() }, { id: t.id, date: day, lines: [{ itemId: plate, received: 4, broken: 0 }] });
    const row = async (branchId?: string) => {
      const r = (await listItemsWithStock(db, { businessId: biz(), branchId }))[0]!;
      return { stock: r.currentStock, value: r.stockValue, price: r.salePrice, varies: r.variesByBranch };
    };
    // A transfer moves plates, not value: each branch's value is its count at the business-wide Rs 200.
    expect(await row(karachi.branchId)).toEqual({ stock: 14, value: 280_000, price: 50_000, varies: false });
    expect(await row(lahore.branchId)).toEqual({ stock: 6, value: 120_000, price: 50_000, varies: false });
    expect(await row()).toEqual({ stock: 20, value: 400_000, price: 50_000, varies: false });
    // The till sees which other branch has it.
    const plates = async (branchId: string) => (await listItemsWithStock(db, { businessId: biz(), branchId }))[0]!.stockElsewhere;
    expect(await plates(lahore.branchId)).toEqual([{ branchName: "Karachi", qty: 14 }]);
    expect((await plates(karachi.branchId))[0]!.qty).toBe(6);

    await setItemBranch(db, biz(), { itemId: plate, branchId: karachi.branchId, sold: true, salePrice: 600 });
    expect(await row(karachi.branchId)).toMatchObject({ price: 60_000, varies: true });
    expect(await row(lahore.branchId)).toMatchObject({ price: 50_000, varies: true });
  });

  it("a sale is voided or edited only at its own branch, so every drawer's cash stays right", async () => {
    const lahoreSale = await sell(lahore, 2);
    const at = (ctx: AppContext) => ({
      businessId: biz(),
      branchId: ctx.branchId,
      warehouseId: ctx.warehouseId,
      amountReceived: 1500,
      receivingAccountId: ctx.cashAccountId,
    });
    const threePlates = { partyId: null, date: day, channel: "pos" as const, items: [{ itemId: plate, qty: 3, unitPrice: 500 }] };
    const refusal = "This bill was made at Main Branch. Delete or change it at a Main Branch till, or take a return here.";
    await expect(voidSale(db, { businessId: biz(), branchId: karachi.branchId }, lahoreSale.id)).rejects.toThrow(refusal);
    await expect(replaceSale(db, at(karachi), lahoreSale.id, threePlates)).rejects.toThrow(refusal);
    expect((await pl(lahore.branchId)).sales).toBe(100_000);

    // At a Lahore till it works: 2 → 3 plates, Lahore's sale, plates and cash.
    const edited = await replaceSale(db, at(lahore), lahoreSale.id, threePlates);
    expect(edited.branchId).toBe(lahore.branchId);
    const stockAt = async (ctx: AppContext) =>
      (await listItemsWithStock(db, { businessId: biz(), branchId: ctx.branchId }))[0]!.currentStock;
    expect([await stockAt(lahore), await stockAt(karachi)]).toEqual([7, 10]);
    expect((await pl(lahore.branchId)).sales).toBe(150_000);
    expect((await pl(karachi.branchId)).sales).toBe(0);
  });

  it("Home for one branch: its own sales, cash drawer (banks stay), stock and best sellers", async () => {
    await sell(lahore, 3);
    await sell(karachi, 1);
    const home = (branchId?: string) =>
      getHomeOverview(db, biz(), { current: period, previous: { start: 0, end: 1 }, bars: [period], asOf: day + 1, branchId });
    const k = await home(karachi.branchId);
    expect(k.sales[0]).toBe(50_000);
    expect(k.chart.sales).toEqual([50_000]);
    // Bills too: Karachi's one sale, not Lahore's.
    expect([k.bills[0], k.chart.bills]).toEqual([1, [1]]);
    expect(k.bestSellers).toMatchObject([{ name: "Dinner plate", qty: 1 }]);
    // Karachi's 9 plates at Rs 200; only Karachi's drawer.
    expect(k.stockValue).toBe(180_000);
    expect(k.cashBank.map((a) => a.balance)).toEqual([50_000]);
    const all = await home();
    expect(all.sales[0]).toBe(200_000);
    expect(all.stockValue).toBe(16 * 20_000);
    expect(all.cashBank).toHaveLength(2);
  });

  it("a cashier's today's sales are their till's branch only, less that branch's returns", async () => {
    await sell(lahore, 3);
    const karachiSale = await sell(karachi, 2);
    const [line] = await db.query.saleItems.findMany({ where: (t, { eq }) => eq(t.saleId, karachiSale.id) });
    await createSaleReturn(
      db,
      {
        businessId: biz(),
        branchId: karachi.branchId,
        warehouseId: karachi.warehouseId,
        cashAccountId: karachi.cashAccountId,
        allowWithoutReceipt: false,
      },
      { saleId: karachiSale.id, date: day, refundMethod: "cash", lines: [{ saleItemId: line!.id, qty: 1, restock: true }] },
    );
    const today = (branchId?: string) =>
      getDashboardSummary(db, { businessId: biz(), todayStart: day, todayEnd: day + 86_400_000, branchId });
    expect((await today(karachi.branchId)).todaySales).toBe(50_000);
    expect((await today(lahore.branchId)).todaySales).toBe(150_000);
    expect((await today()).todaySales).toBe(200_000);
  });
});
