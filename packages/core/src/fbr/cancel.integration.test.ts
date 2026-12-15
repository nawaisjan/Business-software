import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { accounts, branches, businesses, items, saleItems, sales, users, warehouses } from "@business-suite/db/schema";
import type { FbrStatus } from "@business-suite/types";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow, updateRow } from "../lib/db";
import { createSale } from "../invoice/create-sale";
import { replaceSale } from "../invoice/replace-sale";
import { voidSale } from "../invoice/void-sale";
import { getSaleDetail } from "../invoice/get-sale-detail";
import { getBillHistory } from "../invoice/bill-history";
import { createSaleReturn } from "../returns/create-sale-return";
import { recordAudit } from "../audit/record-audit";
import { getAccountBalance } from "../accounts/get-account-balance";
import { getStockLevel } from "../inventory/get-stock-level";
import { updateTaxSettings } from "../tax/tax-types";
import { cancelFbrBill, checkFbrCancel } from "./cancel";
import { countFbrAlerts, listFbrBills } from "./bills";
import { resendFbrBill } from "./setup";

describe("FBR: a bill FBR has is locked and only cancelled (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let soapId: string;
  let userId: string;
  const now = Date.now();
  const NUMBER = "7000007DI1747119701593";
  const why = { reason: "mistake" } as const;

  const input = (extra: { remadeFromSaleId?: string } = {}) => ({
    partyId: null,
    date: now,
    channel: "pos" as const,
    items: [{ itemId: soapId, qty: 10, unitPrice: 100 }],
    ...extra,
  });
  const saleCtx = () => ({ businessId, warehouseId, amountReceived: 1180, receivingAccountId: cashId, createdBy: userId });
  const sell = (extra?: { remadeFromSaleId?: string }) => createSale(db, saleCtx(), input(extra));
  const set = (id: string, fields: Partial<typeof sales.$inferInsert>) => updateRow(db, sales, id, fields);
  const sent = async (status: FbrStatus = "sent") => {
    const sale = await sell();
    await set(sale.id, { fbrStatus: status, ...(status === "sent" ? { fbrInvoiceNo: NUMBER, fbrSentAt: now } : {}) });
    return sale;
  };
  const cash = () => getAccountBalance(db, { businessId, accountId: cashId });
  const stock = () => getStockLevel(db, { businessId, itemId: soapId });
  const detail = async (saleId: string) => (await getSaleDetail(db, { businessId, saleId }))!;

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (
      await insertRow(db, businesses, { name: "Shop", businessType: "general_store", ntn: "8885801-2", province: "sindh" })
    ).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" })).id;
    soapId = (await insertRow(db, items, { businessId, name: "Soap", salePrice: 10000, hsnCode: "3401.1100" })).id;
    userId = (await insertRow(db, users, { businessId, name: "Sana", role: "owner", pinHash: "x" })).id;
    await updateTaxSettings(db, businessId, { salesTaxEnabled: true, pricesIncludeTax: false });
    await updateRow(db, businesses, businessId, { fbrMode: "live" });
  });

  it.each([
    ["sent", "Cancel it on FBR first"],
    ["sending", "going to FBR now"],
    ["unknown", "Check on FBR's website"],
  ] as const)("a bill that is %s can't be deleted or edited, and nothing moves", async (status, message) => {
    const sale = await sent(status);
    const before = await cash();
    await expect(voidSale(db, { businessId }, sale.id, why)).rejects.toThrow(message);
    await expect(replaceSale(db, saleCtx(), sale.id, input())).rejects.toThrow(message);
    expect((await detail(sale.id)).voidedAt).toBeNull();
    expect(await cash()).toBe(before);
    expect(await db.select({ id: sales.id }).from(sales)).toHaveLength(1);
  });

  it.each(["pending", "failed"] as const)("a %s bill is edited and deleted as before: FBR never had it", async (status) => {
    const edited = await replaceSale(db, saleCtx(), (await sent(status)).id, input());
    expect(edited.fbrStatus).toBe("pending");
    expect((await voidSale(db, { businessId }, edited.id, why)).voidedAt).not.toBeNull();
    expect((await listFbrBills(db, businessId)).rows).toEqual([]);
  });

  it("cancelled on FBR: reversed here, keeps FBR's number, who and why; made again it goes to FBR as new", async () => {
    const before = { cash: await cash(), stock: await stock() };
    const sale = await sent();
    await checkFbrCancel(db, { businessId }, sale.id);
    expect((await detail(sale.id)).voidedAt).toBeNull(); // checking changes nothing
    await expect(cancelFbrBill(db, { businessId, userId }, sale.id)).rejects.toThrow(); // a reason is needed

    await cancelFbrBill(db, { businessId, userId }, sale.id, { reason: "other", note: "wrong NTN" });
    expect(await cash()).toBe(before.cash);
    expect(await stock()).toBe(before.stock);
    expect(await detail(sale.id)).toMatchObject({
      fbr: { status: "cancelled", invoiceNo: NUMBER, sentAt: now },
      deleted: { byName: "Sana", reason: "other", note: "wrong NTN" },
    });
    await expect(cancelFbrBill(db, { businessId }, sale.id, why)).rejects.toThrow("already cancelled");
    expect((await listFbrBills(db, businessId)).rows).toEqual([]);

    const again = await sell({ remadeFromSaleId: sale.id });
    expect(again).toMatchObject({ fbrStatus: "pending", fbrInvoiceNo: null, remadeFromSaleId: sale.id });
  });

  it("says why it can't be cancelled before the owner cancels it at FBR: a return, another branch, not with FBR", async () => {
    const returned = await sent();
    const [line] = await db.select().from(saleItems).where(eq(saleItems.saleId, returned.id));
    await createSaleReturn(
      db,
      { businessId, warehouseId, cashAccountId: cashId, allowWithoutReceipt: true },
      { saleId: returned.id, date: now, refundMethod: "cash", lines: [{ saleItemId: line!.id, qty: 1, restock: true }] },
    );
    await expect(checkFbrCancel(db, { businessId }, returned.id)).rejects.toThrow("has a return");
    await expect(cancelFbrBill(db, { businessId }, returned.id, why)).rejects.toThrow("has a return");
    expect((await detail(returned.id)).fbr!.status).toBe("sent"); // all or nothing

    const lahore = (await insertRow(db, branches, { businessId, name: "Lahore" })).id;
    const karachi = (await insertRow(db, branches, { businessId, name: "Karachi" })).id;
    const other = await sent();
    await set(other.id, { branchId: lahore });
    await expect(checkFbrCancel(db, { businessId, branchId: karachi }, other.id)).rejects.toThrow("made at Lahore");

    await expect(checkFbrCancel(db, { businessId }, (await sell()).id)).rejects.toThrow("Only a bill FBR has");
    await expect(checkFbrCancel(db, { businessId: "other-shop" }, other.id)).rejects.toThrow("not found");
  });

  it("deleted here while it was going to FBR (an offline till): the owner is told, and finishes it without a reason", async () => {
    const sale = await sell();
    await voidSale(db, { businessId, userId }, sale.id, why);
    expect((await listFbrBills(db, businessId)).rows).toEqual([]);
    // The server had sent it already; both changes meet on the bill.
    await set(sale.id, { fbrStatus: "sent", fbrInvoiceNo: NUMBER, fbrSentAt: now });
    const open = await listFbrBills(db, businessId);
    expect(open.counts).toEqual({ waiting: 0, failed: 0, unknown: 1 });
    expect(open.rows).toEqual([expect.objectContaining({ id: sale.id, fbrStatus: "sent", deleted: true })]);
    expect(await countFbrAlerts(db, businessId, now)).toEqual({ late: 0, problems: 1 });

    const before = await cash();
    await checkFbrCancel(db, { businessId }, sale.id);
    await cancelFbrBill(db, { businessId }, sale.id);
    expect(await cash()).toBe(before); // not reversed twice
    expect((await listFbrBills(db, businessId)).rows).toEqual([]);
    expect(await countFbrAlerts(db, businessId, now)).toEqual({ late: 0, problems: 0 });
  });

  it("deleted here with no answer from FBR: not found there = no longer for FBR, never sent", async () => {
    const sale = await sell();
    await voidSale(db, { businessId }, sale.id, why);
    await set(sale.id, { fbrStatus: "unknown" });
    expect((await listFbrBills(db, businessId)).counts.unknown).toBe(1);
    expect(await resendFbrBill(db, businessId, sale.id)).toBeNull();
    expect((await listFbrBills(db, businessId)).rows).toEqual([]);
  });

  it("the bill's history names who deleted it: the cancel itself, or the delete before it", async () => {
    const log = (entityId: string, action: string, name: string, at: number) =>
      recordAudit(db, { businessId, actor: { id: userId, name }, action, entityType: "sale", entityId, summary: action, at });
    const deletedBy = async (id: string) =>
      (await getBillHistory(db, { businessId, kind: "sale", id }))!.find((e) => e.kind === "voided")!.by;

    const cancelled = await sent();
    await cancelFbrBill(db, { businessId, userId }, cancelled.id, why);
    await log(cancelled.id, "fbr.cancel", "Sana", now);
    expect(await deletedBy(cancelled.id)).toBe("Sana");

    const offline = await sell();
    await voidSale(db, { businessId, userId }, offline.id, why);
    await log(offline.id, "fbr.cancel", "Sana", now + 2);
    await log(offline.id, "sale.void", "Bilal", now + 1);
    expect(await deletedBy(offline.id)).toBe("Bilal");
  });
});
