import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { businesses, warehouses, items, accounts, purchaseItems } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { enableSalesTax } from "../test-utils/sales-tax";
import { insertRow } from "../lib/db";
import { createSale } from "./create-sale";
import { createPurchase } from "./create-purchase";
import { voidSale } from "./void-sale";
import { getSaleDetail } from "./get-sale-detail";
import { getPurchaseDetail } from "./get-purchase-detail";
import { saleSetsPrices } from "./sale-discount";
import { createItem } from "../inventory/create-item";
import { createSaleReturn } from "../returns/create-sale-return";
import { getReturnableSale } from "../returns/get-returnable-sale";
import { getProfitReport } from "../reports/get-profit-report";
import { topSellingItems } from "../reports/get-sales-analytics";
import { getDiscounts } from "../books/more-reports";
import { loadFbrBill } from "../fbr/send";
import { updateBillSettings } from "../settings/update-business-profile";
import type { CreateSaleInput } from "../validation/sale.schema";

/** A discount on one item of a bill (plans/research/sale-screen.md step 3). */
describe("item discount (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let cupId: string;
  let plateId: string;
  const now = Date.now();
  const all = { start: now - 86_400_000, end: now + 86_400_000 };

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (await insertRow(db, businesses, { name: "Shop", businessType: "general_store" }))!.id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" }))!.id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" }))!.id;
    const add = async (name: string, salePrice: number, purchasePrice: number) =>
      (await createItem(db, { businessId, warehouseId }, { name, salePrice, purchasePrice, openingStock: 50 })).id;
    cupId = await add("Cup", 200, 100);
    plateId = await add("Plate", 100, 50);
  });

  /** 3 cups at 200 less 10% = 540, a plate at 100 less Rs 20 = 80. */
  const lines = (): CreateSaleInput["items"] => [
    { itemId: cupId, qty: 3, unitPrice: 200, discountPercent: 10 },
    { itemId: plateId, qty: 1, unitPrice: 100, discountFlat: 20 },
  ];
  const sell = (paid: number, over: Partial<CreateSaleInput> = {}) =>
    createSale(
      db,
      { businessId, warehouseId, cashAccountId: cashId },
      { partyId: null, date: now, channel: "invoice", items: lines(), payments: [{ accountId: cashId, amount: paid }], ...over },
    );
  const detail = async (saleId: string) => (await getSaleDetail(db, { businessId, saleId }))!;
  const discountsGiven = async () => (await getDiscounts(db, businessId, [all])).onBills[0];

  it("comes off its own line; the bill discount and tax work on what's left", async () => {
    await enableSalesTax(db, businessId, 18);
    // 620 − 10% = 558, + 18% = 658.44.
    const sale = await sell(658.44, { discountPercent: 10 });
    const bill = await detail(sale.id);
    expect(bill).toMatchObject({ subtotal: 62000, discount: 6200, tax: 10044, total: 65844 });
    expect(bill.lines).toEqual([
      expect.objectContaining({ itemDiscount: 6000, lineTotal: 54000, discount: 5400, tax: 8748, amount: 57348 }),
      expect.objectContaining({ itemDiscount: 2000, lineTotal: 8000, discount: 800, tax: 1296, amount: 8496 }),
    ]);
    // FBR gets everything taken off the line, and the value that was left.
    expect((await loadFbrBill(db, businessId, sale.id))!.lines[0]).toMatchObject({ taxable: 48600, tax: 8748, discount: 11400 });
  });

  it("reports count it: profit, best sellers and discounts given, until the bill is deleted", async () => {
    const sale = await sell(620);
    const profit = async () => (await getProfitReport(db, { businessId, dateStart: all.start, dateEnd: all.end })).summary;
    expect(await profit()).toMatchObject({ netSales: 62000, cost: 35000 });
    const top = await topSellingItems(db, undefined as never, 5);
    expect(top.map((i) => Number(i.sales))).toEqual([54000, 8000]);
    expect(await discountsGiven()).toBe(8000);
    await voidSale(db, { businessId }, sale.id);
    expect(await discountsGiven()).toBe(0);
  });

  it("a return gives back what was paid, and takes the same off the profit", async () => {
    const sale = await sell(620);
    const cups = (await getReturnableSale(db, businessId, sale.id))!.lines[0]!;
    expect(cups.billAmount).toBe(54000);
    const back = await createSaleReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: false },
      { saleId: sale.id, date: now, refundMethod: "cash", lines: [{ saleItemId: cups.saleItemId, qty: 1, restock: true }] },
    );
    expect(back.total).toBe(18000);
    const { summary } = await getProfitReport(db, { businessId, dateStart: all.start, dateEnd: all.end });
    expect(summary).toMatchObject({ netSales: 44000, cost: 25000 });
  });

  it("never takes off more than the line, and refuses a bad percent", async () => {
    const sale = await sell(0.01, {
      items: [
        { itemId: plateId, qty: 1, unitPrice: 100, discountFlat: 500 },
        { itemId: cupId, qty: 1, unitPrice: 0.01 },
      ],
    });
    expect((await detail(sale.id)).lines[0]).toMatchObject({ itemDiscount: 10000, lineTotal: 0, amount: 0 });
    await expect(sell(100, { items: [{ itemId: plateId, qty: 1, unitPrice: 100, discountPercent: 101 }] })).rejects.toThrow();
    await expect(sell(100, { items: [{ itemId: plateId, qty: 1, unitPrice: 100, discountFlat: -5 }] })).rejects.toThrow();
  });

  it("needs the discount permission, like a bill discount", async () => {
    const plain = { itemId: cupId, qty: 1, unitPrice: 200 };
    expect(await saleSetsPrices(db, businessId, { items: [plain] })).toBe(false);
    expect(await saleSetsPrices(db, businessId, { items: [{ ...plain, discountPercent: 0 }] })).toBe(false);
    expect(await saleSetsPrices(db, businessId, { items: [{ ...plain, discountPercent: 5 }] })).toBe(true);
    expect(await saleSetsPrices(db, businessId, { items: [{ ...plain, discountFlat: 1 }] })).toBe(true);
  });

  it("on a purchase, the stock goes in at what was really paid", async () => {
    const mugId = (await insertRow(db, items, { businessId, name: "Mug", salePrice: 20000 }))!.id;
    const purchase = await createPurchase(
      db,
      { businessId, warehouseId, amountPaid: 900, payingAccountId: cashId },
      { partyId: null, date: now, items: [{ itemId: mugId, qty: 10, unitCost: 100, discountPercent: 10 }] },
    );
    expect(purchase).toMatchObject({ total: 90000, discount: 0 });
    expect((await getPurchaseDetail(db, { businessId, purchaseId: purchase.id }))!.lines[0]).toMatchObject({
      itemDiscount: 10000,
      lineTotal: 90000,
      unitCost: 10000,
    });
    const [line] = await db.select().from(purchaseItems).where(eq(purchaseItems.purchaseId, purchase.id));
    expect(line!.amount).toBe(90000);
    // Sold at once: its cost is Rs 90, not Rs 100.
    await sell(200, { items: [{ itemId: mugId, qty: 1, unitPrice: 200 }] });
    const { summary } = await getProfitReport(db, { businessId, dateStart: all.start, dateEnd: all.end });
    expect(summary).toMatchObject({ netSales: 20000, cost: 9000 });
  });

  it("the shop switches the field on, and other saves leave it alone", async () => {
    const base = { billHeader: "", billFooter: "", billLanguage: "en" as const, billShowLogo: true, billShowBalance: true };
    expect((await updateBillSettings(db, businessId, { ...base, billLineDiscount: true })).billLineDiscount).toBe(true);
    expect((await updateBillSettings(db, businessId, base)).billLineDiscount).toBe(true);
  });
});
