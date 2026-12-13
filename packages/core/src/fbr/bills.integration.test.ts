import { describe, it, expect, beforeEach } from "vitest";
import { businesses, warehouses, items, accounts, parties, sales } from "@business-suite/db/schema";
import { createTestDb } from "../test-utils/create-test-db";
import { insertRow, updateRow } from "../lib/db";
import { createSale } from "../invoice/create-sale";
import { voidSale } from "../invoice/void-sale";
import { getSaleDetail } from "../invoice/get-sale-detail";
import { getSaleReport } from "../reports/get-sale-report";
import { createParty } from "../ledger/create-party";
import { updateTaxSettings } from "../tax/tax-types";
import { getAlerts } from "../alerts/alerts";
import { FBR_LATE_MS, countFbrAlerts, getFbrBillProblems, listFbrBills } from "./bills";

describe("FBR bills: list, alerts, problems (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>;
  let businessId: string;
  let warehouseId: string;
  let cashId: string;
  let soapId: string;
  const now = Date.now();

  const sell = (partyId: string | null = null, itemId = soapId) =>
    createSale(
      db,
      { businessId, warehouseId, amountReceived: 1180, receivingAccountId: cashId },
      { partyId, date: now, channel: "pos", items: [{ itemId, qty: 10, unitPrice: 100 }] },
    );
  const set = (id: string, fields: Partial<typeof sales.$inferInsert>) => updateRow(db, sales, id, fields);

  beforeEach(async () => {
    db = await createTestDb();
    businessId = (
      await insertRow(db, businesses, { name: "Shop", businessType: "general_store", ntn: "8885801-2", province: "sindh" })
    ).id;
    warehouseId = (await insertRow(db, warehouses, { businessId, name: "Main" })).id;
    cashId = (await insertRow(db, accounts, { businessId, name: "Cash", type: "cash" })).id;
    soapId = (await insertRow(db, items, { businessId, name: "Soap", salePrice: 10000, hsnCode: "3401.1100" })).id;
    await updateTaxSettings(db, businessId, { salesTaxEnabled: true, pricesIncludeTax: false });
    await updateRow(db, businesses, businessId, { fbrMode: "live" });
  });

  it("lists bills FBR doesn't have yet, oldest first, with counts; not sent, deleted or other shops' bills", async () => {
    const waiting = await sell();
    const failed = await sell();
    const unknown = await sell();
    const sent = await sell();
    const deleted = await sell();
    await set(waiting.id, { createdAt: now - 1000 });
    await set(failed.id, { fbrStatus: "failed", fbrError: "Provide proper HS Code" });
    await set(unknown.id, { fbrStatus: "unknown" });
    await set(sent.id, { fbrStatus: "sent", fbrInvoiceNo: "7000007DI1747119701593" });
    await voidSale(db, { businessId }, deleted.id);
    const other = (await insertRow(db, businesses, { name: "Other", businessType: "general_store" })).id;

    const bills = await listFbrBills(db, businessId);
    expect(bills.counts).toEqual({ waiting: 1, failed: 1, unknown: 1 });
    expect(bills.rows.map((r) => r.id)).toEqual([waiting.id, failed.id, unknown.id]);
    expect(bills.rows[1]).toMatchObject({ fbrStatus: "failed", fbrError: "Provide proper HS Code", total: 118000 });
    expect((await listFbrBills(db, other)).rows).toEqual([]);
  });

  it("alerts: waiting over 12 hours is late; refused and not-known bills need the owner", async () => {
    const fresh = await sell();
    const old = await sell();
    await set(old.id, { createdAt: now - FBR_LATE_MS - 1 });
    expect(await countFbrAlerts(db, businessId, now)).toEqual({ late: 1, problems: 0 });
    await set(fresh.id, { fbrStatus: "unknown" });
    expect((await getAlerts(db, businessId, ["fbr"], now)).fbr).toEqual({ late: 1, problems: 1 });
    await set(old.id, { fbrStatus: "sent" });
    await set(fresh.id, { fbrStatus: "sent" });
    expect((await getAlerts(db, businessId, ["fbr"], now)).fbr).toBeUndefined();
    expect((await getAlerts(db, businessId, [], now)).fbr).toBeUndefined();
  });

  it("the sales list shows each bill's FBR state and filters by it; the bill detail carries FBR's answer", async () => {
    const a = await sell();
    const b = await sell();
    await set(b.id, { fbrStatus: "sent", fbrInvoiceNo: "7000007DI1747119701593", fbrSentAt: now });
    const report = (f?: Parameters<typeof getSaleReport>[1]["fbrStatuses"]) =>
      getSaleReport(db, { businessId, dateStart: now - 1000, dateEnd: now + 1000, fbrStatuses: f });
    expect(new Map((await report()).rows.map((r) => [r.id, r.fbrStatus]))).toEqual(
      new Map([
        [a.id, "pending"],
        [b.id, "sent"],
      ]),
    );
    expect((await report(["failed", "unknown"])).rows).toEqual([]);
    expect((await report(["sent"])).rows.map((r) => r.id)).toEqual([b.id]);
    expect((await getSaleDetail(db, { businessId, saleId: b.id }))!.fbr).toEqual({
      status: "sent",
      invoiceNo: "7000007DI1747119701593",
      error: null,
      sentAt: now,
    });
    await updateRow(db, businesses, businessId, { fbrMode: "off" });
    expect((await getSaleDetail(db, { businessId, saleId: (await sell()).id }))!.fbr).toBeNull();
  });

  it("a bill's problems come from today's details, each with what to open to fix it", async () => {
    const noHs = (await insertRow(db, items, { businessId, name: "Biscuit", salePrice: 5000 })).id;
    const buyer = await createParty(
      db,
      { businessId },
      { name: "Ali Traders", type: "customer", strn: "3277876175852", openingBalance: 0 },
    );
    const sale = await sell(buyer.id, noHs);
    const problems = await getFbrBillProblems(db, businessId, sale.id);
    expect(problems).toEqual([
      expect.objectContaining({ code: "buyerTaxId", partyId: buyer.id, text: expect.stringContaining("NTN or CNIC") }),
      expect.objectContaining({ code: "hsCode", itemId: noHs, text: "Add the HS code for Biscuit (like 1234.5678)." }),
    ]);
    // Fixed: nothing left on our side.
    await updateRow(db, items, noHs, { hsnCode: "1905.9010" });
    await updateRow(db, parties, buyer.id, { taxId: "1234567" });
    expect(await getFbrBillProblems(db, businessId, sale.id)).toEqual([]);
    await expect(getFbrBillProblems(db, "other-shop", sale.id)).rejects.toThrow("Sale not found.");
  });
});
